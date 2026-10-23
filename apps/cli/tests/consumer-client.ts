import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { Page } from "@playwright/test";
import { expect } from "./installation.js";

export async function controlledClient(
  origin: string,
  name = "Controlled MCP client",
  authMethod: "none" | "client_secret_basic" | "client_secret_post" = "none",
  refresh = true,
) {
  const callbacks: URL[] = [];
  const listener = createServer((request, response) => {
    callbacks.push(new URL(request.url ?? "/", "http://127.0.0.1"));
    response
      .writeHead(200, { "Content-Type": "text/html" })
      .end("<!doctype html><h1>Client callback received</h1>");
  });
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  if (!address || typeof address === "string") {
    throw new Error("No callback listener");
  }
  const redirect = `http://127.0.0.1:${address.port}/callback`;
  const registration = await fetch(`${origin}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      application_type: "native",
      redirect_uris: [redirect],
      client_name: name,
      grant_types: refresh
        ? ["authorization_code", "refresh_token"]
        : ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: authMethod,
      scope: "mcp",
    }),
  });
  expect(registration.status).toBe(201);
  const metadata = (await registration.json()) as {
    client_id: string;
    client_secret?: string;
  };
  return {
    id: metadata.client_id,
    secret: metadata.client_secret,
    redirect,
    callbacks,
    authorization(resource: string, overrides: Record<string, string> = {}) {
      const verifier = randomBytes(32).toString("base64url");
      const state = randomBytes(32).toString("base64url");
      const params = new URLSearchParams({
        client_id: metadata.client_id,
        redirect_uri: redirect,
        response_type: "code",
        resource,
        scope: "mcp",
        state,
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
        code_challenge_method: "S256",
        ...overrides,
      });
      return {
        url: `${origin}/oauth/authorize?${params}`,
        verifier,
        state,
        resource,
      };
    },
    async exchange(
      code: string,
      verifier: string,
      resource: string,
      overrides: Record<string, string> = {},
    ) {
      return fetch(`${origin}/oauth/token`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          ...(authMethod === "client_secret_basic"
            ? {
                Authorization: `Basic ${Buffer.from(`${metadata.client_id}:${metadata.client_secret}`).toString("base64")}`,
              }
            : {}),
        },
        body: new URLSearchParams({
          ...(authMethod === "client_secret_post"
            ? { client_secret: metadata.client_secret ?? "" }
            : {}),
          grant_type: "authorization_code",
          client_id: metadata.client_id,
          redirect_uri: redirect,
          code,
          code_verifier: verifier,
          resource,
          ...overrides,
        }),
      });
    },
    async refresh(
      refreshToken: string,
      resource: string,
      overrides: Record<string, string> = {},
    ) {
      return fetch(`${origin}/oauth/token`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          ...(authMethod === "client_secret_basic"
            ? {
                Authorization: `Basic ${Buffer.from(`${metadata.client_id}:${metadata.client_secret}`).toString("base64")}`,
              }
            : {}),
        },
        body: new URLSearchParams({
          ...(authMethod === "client_secret_post"
            ? { client_secret: metadata.client_secret ?? "" }
            : {}),
          grant_type: "refresh_token",
          client_id: metadata.client_id,
          refresh_token: refreshToken,
          resource,
          ...overrides,
        }),
      });
    },
    async authorize(page: Page, resource: string, password?: string) {
      const request = this.authorization(resource);
      await page.goto(request.url);
      if (password) {
        await page
          .getByLabel("Enrollment Password", { exact: true })
          .fill(password);
        await page
          .getByRole("button", { name: "Continue", exact: true })
          .click();
      }
      await expect
        .poll(async () => {
          return (
            (await page
              .getByRole("button", {
                name: "Continue authorization",
                exact: true,
              })
              .count()) +
            (await page
              .getByRole("button", { name: "Authorize client", exact: true })
              .count())
          );
        })
        .toBeGreaterThan(0);
      if (
        await page
          .getByRole("button", { name: "Continue authorization", exact: true })
          .isVisible()
      ) {
        await page
          .getByRole("button", { name: "Continue authorization", exact: true })
          .click();
      }
      await expect(
        page.getByText(
          "This client can use this Access Group's current permissions.",
          { exact: false },
        ),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Authorize client", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "Client callback received" }),
      ).toBeVisible();
      const callback = callbacks.at(-1);
      expect(callback?.searchParams.get("state")).toBe(request.state);
      expect(callback?.searchParams.get("iss")).toBe(`${origin}/oauth`);
      const code = callback?.searchParams.get("code");
      expect(code).toBeTruthy();
      return { ...request, code: code ?? "" };
    },
    async enroll(page: Page, resource: string, password?: string) {
      const approved = await this.authorize(page, resource, password);
      const response = await this.exchange(
        approved.code,
        approved.verifier,
        resource,
      );
      expect(response.status).toBe(200);
      const tokens = (await response.json()) as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
        id_token?: string;
      };
      expect(tokens.id_token).toBeUndefined();
      expect(tokens.expires_in).toBeGreaterThan(0);
      expect(tokens.expires_in).toBeLessThanOrEqual(300);
      expect(tokens.refresh_token).toBeTruthy();
      return tokens;
    },
    async close() {
      listener.closeAllConnections();
      listener.close();
      await once(listener, "close");
    },
  };
}
