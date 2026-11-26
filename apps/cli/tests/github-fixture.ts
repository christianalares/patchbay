import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import type { BrowserContext } from "@playwright/test";
import { expect } from "./installation.js";

type GitHubPerson = {
  id: number;
  login: string;
  email: string;
  verified?: boolean;
  emailFailure?: "network" | "json";
};

export const operator = {
  id: 123,
  login: "octocat",
  email: "octocat@example.test",
};

export const friend = {
  id: 456,
  login: "friend",
  email: "friend@example.test",
};

const clientId = "fixture-github-client-id";
const clientSecret = "fixture-github-client-secret";

export async function githubFixture(origin: string) {
  const callback = `${origin}/api/auth/callback/github`;
  const codes = new Map<string, { person: GitHubPerson; challenge: string }>();
  const tokens = new Map<string, GitHubPerson>();
  let person: GitHubPerson = operator;
  let tokenExchanges = 0;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", origin);
    if (url.pathname === "/login/oauth/authorize") {
      const query = url.searchParams;
      const state = query.get("state");
      const challenge = query.get("code_challenge");
      const scopes = (query.get("scope") ?? "").split(/[ ,]+/).sort();
      if (
        !state ||
        !challenge ||
        query.get("code_challenge_method") !== "S256" ||
        query.get("client_id") !== clientId ||
        query.get("redirect_uri") !== callback ||
        scopes.join(",") !== "read:user,user:email"
      ) {
        response.writeHead(400).end();
        return;
      }

      const code = randomUUID();
      codes.set(code, { person, challenge });
      const redirect = new URL(callback);
      redirect.search = new URLSearchParams({ code, state }).toString();
      response.writeHead(302, { Location: redirect.href }).end();
      return;
    }

    response.setHeader("Content-Type", "application/json");
    if (url.pathname === "/login/oauth/access_token") {
      const body: Uint8Array[] = [];
      for await (const chunk of request) {
        body.push(chunk);
      }

      const query = new URLSearchParams(Buffer.concat(body).toString());
      const code = query.get("code") ?? "";
      const exchange = codes.get(code);
      codes.delete(code);
      const challenge = createHash("sha256")
        .update(query.get("code_verifier") ?? "")
        .digest("base64url");
      if (
        request.method !== "POST" ||
        !exchange ||
        exchange.challenge !== challenge ||
        query.get("redirect_uri") !== callback ||
        query.get("client_id") !== clientId ||
        query.get("client_secret") !== clientSecret
      ) {
        response.writeHead(400).end(JSON.stringify({ error: "bad_exchange" }));
        return;
      }

      const token = randomUUID();
      tokens.set(token, exchange.person);
      tokenExchanges++;
      response.end(
        JSON.stringify({
          access_token: token,
          token_type: "bearer",
          scope: "read:user,user:email",
        }),
      );
      return;
    }

    const account = tokens.get(request.headers.authorization?.slice(7) ?? "");
    if (!account) {
      response.writeHead(401).end("{}");
      return;
    }

    if (url.pathname === "/user") {
      response.end(
        JSON.stringify({ id: account.id, login: account.login, email: null }),
      );
      return;
    }

    if (url.pathname === "/user/emails") {
      if (account.emailFailure === "network") {
        response.destroy();
        return;
      }
      if (account.emailFailure === "json") {
        response.end("malformed GitHub email response");
        return;
      }
      response.end(
        JSON.stringify([
          { email: "secondary@example.test", verified: true, primary: false },
          {
            email: account.email,
            verified: account.verified ?? true,
            primary: true,
            visibility: "private",
          },
        ]),
      );
      return;
    }

    response.writeHead(404).end("{}");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected a GitHub fixture listener.");
  }
  const upstream = `http://127.0.0.1:${address.port}`;
  const preloader = fileURLToPath(
    new URL("./fixtures/github-transport.mjs", import.meta.url),
  );

  async function authorize(url: URL) {
    expect(url.origin).toBe("https://github.com");
    expect(url.pathname).toBe("/login/oauth/authorize");
    const endpoint = new URL(url.pathname + url.search, upstream);
    const response = await fetch(endpoint, { redirect: "manual" });
    expect(response.status).toBe(302);
    return response;
  }

  return {
    environment: {
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${preloader}`,
      PATCHBAY_TEST_GITHUB_ORIGIN: upstream,
      PATCHBAY_GITHUB_CLIENT_ID: clientId,
      PATCHBAY_GITHUB_CLIENT_SECRET: clientSecret,
    },
    select(account: GitHubPerson) {
      person = account;
    },
    get tokenExchanges() {
      return tokenExchanges;
    },
    authorize,
    async intercept(context: BrowserContext) {
      await context.route("https://github.com/**", async (route) => {
        const url = new URL(route.request().url());
        const response = await authorize(url);
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: "",
        });
      });
    },
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
