import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import {
  catalogOAuthPublicSetup,
  providerDefinitionSchema,
} from "@patchbay/contracts";
import type { Page } from "@playwright/test";
import { z } from "zod";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect } from "./installation.js";
import { updateRpc } from "./provider-updates.js";
import { upstreamOAuthFixture } from "./upstream-oauth.js";

export const gmailScope = "https://www.googleapis.com/auth/gmail.readonly";
export async function gmailFixture() {
  const oauth = await upstreamOAuthFixture();
  oauth.controls.scope = gmailScope;
  oauth.controls.uniqueTokens = true;
  const calls: {
    url: string;
    method: string;
    body: string;
    headers: IncomingHttpHeaders;
    account: string | undefined;
  }[] = [];
  const controls = { status: 200, lost: false, output: undefined as unknown };
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) {
      body += chunk;
    }
    const token = (request.headers.authorization ?? "").replace(/^Bearer /, "");
    const account = oauth.accessTokens.get(token);
    calls.push({
      url: request.url ?? "",
      method: request.method ?? "",
      body,
      headers: request.headers,
      account,
    });
    if (controls.lost) {
      response.destroy();
      return;
    }
    const url = new URL(request.url ?? "", "http://fixture.invalid");
    const status = account ? controls.status : 401;
    let output: unknown = controls.output;
    if (status !== 200) {
      output = { error: { message: "gmail-error-content-canary" } };
    } else if (output === undefined) {
      if (url.pathname.endsWith("/profile")) {
        output = {
          emailAddress: `${account}@example.test`,
          historyId: "1",
          extra: { preserved: true },
        };
      } else if (url.pathname.endsWith("/messages")) {
        output = url.searchParams.has("pageToken")
          ? {}
          : {
              messages: [{ id: `${account}-message +`, threadId: "thread-1" }],
              nextPageToken: "next + page",
              resultSizeEstimate: 1,
            };
      } else {
        output = {
          id: decodeURIComponent(url.pathname.split("/").at(-1) ?? ""),
          threadId: "thread-1",
          snippet: "gmail-snippet-content-canary",
          payload: {
            mimeType: "multipart/mixed",
            headers: [
              { name: "Subject", value: "gmail-subject-content-canary" },
            ],
            ...(url.searchParams.get("format") === "full"
              ? {
                  parts: [
                    {
                      mimeType: "text/html",
                      body: {
                        data: "PGI-Z21haWwtYm9keS1jb250ZW50LWNhbmFyeTwvYj4_",
                        size: 32,
                      },
                    },
                    {
                      filename: "report.pdf",
                      body: {
                        attachmentId: "never-fetch-attachment",
                        size: 1234,
                      },
                    },
                  ],
                }
              : {}),
          },
          future: { preserve: [null, true, { nested: "JSON" }] },
        };
      }
    }
    response
      .writeHead(status, { "Content-Type": "application/json" })
      .end(JSON.stringify(output));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing fixture listener");
  }
  return {
    oauth,
    calls,
    controls,
    endpoint: `http://127.0.0.1:${address.port}/gmail/v1`,
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
      await oauth.close();
    },
  };
}
const itemsSchema = z.array(
  z.object({
    connectionId: z.string(),
    toolId: z.string(),
    toolName: z.string(),
    definitionFingerprint: z.string(),
  }),
);
export async function gmailHarness(
  installation: Parameters<typeof consumerInstallation>[0],
) {
  const app = await consumerInstallation(installation);
  await app.server.stop();
  const serve = () => {
    return installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-upstream-oauth",
    ]);
  };
  let server = serve();
  await server.ready();
  const upstream = await gmailFixture();
  async function request(
    path: string,
    input?: unknown,
    method?: string,
    headers = app.headers,
  ) {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method: method ?? (input === undefined ? "GET" : "POST"),
        headers,
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      },
    );
    const body = await response.json();
    return { status: response.status, body, response };
  }
  const listing = await request("catalog");
  const released = listing.body.providers.find(
    (entry: { origin: string; providerId: string }) => {
      return entry.origin === "bundled" && entry.providerId === "gmail";
    },
  );
  expect(released?.status).toBe("compatible");
  const selection = {
    origin: "bundled",
    providerId: "gmail",
    revision: released.revision,
    digest: released.digest,
  };
  const fork = await request("catalog/local/fork", selection);
  expect(fork.status).toBe(200);
  const definition = providerDefinitionSchema.parse(
    JSON.parse(fork.body.definitionJson),
  );
  const setup = definition.setups[0];
  if (
    !setup ||
    !("document" in setup.target) ||
    setup.authentication.type !== "oauth-code"
  ) {
    throw new Error("Missing released Gmail OAuth projection");
  }
  // Labelled test-only Owner fork: replace only resource/issuer endpoint URLs.
  // Exact authored operations, schemas, scopes, fixed parameters and guide remain.
  setup.target.baseUrl = upstream.endpoint;
  setup.target.document.servers = [{ url: upstream.endpoint }];
  const schemes = z
    .record(z.string(), z.unknown())
    .parse(
      z.record(z.string(), z.unknown()).parse(setup.target.document.components)
        .securitySchemes,
    );
  const scheme = z
    .looseObject({
      flows: z.object({ authorizationCode: z.record(z.string(), z.unknown()) }),
    })
    .parse(schemes.GoogleOAuth);
  scheme.flows.authorizationCode.authorizationUrl = `${upstream.oauth.origin}/authorize`;
  scheme.flows.authorizationCode.tokenUrl = `${upstream.oauth.origin}/token`;
  schemes.GoogleOAuth = scheme;
  setup.target.document.components = { securitySchemes: schemes };
  setup.authentication.setup.issuer = upstream.oauth.origin;
  setup.authentication.setup.metadataEndpoint = `${upstream.oauth.origin}/metadata`;
  setup.authentication.setup.authorizationEndpoint = `${upstream.oauth.origin}/authorize`;
  setup.authentication.setup.tokenEndpoint = `${upstream.oauth.origin}/token`;
  const imported = await request(
    `catalog/local/import?providerId=${fork.body.providerId}&revision=1`,
    definition,
  );
  expect(imported.status, JSON.stringify(imported.body)).toBe(200);
  const provider = imported.body;
  const publicSetup = catalogOAuthPublicSetup(setup);
  if (!publicSetup) {
    throw new Error("Missing OAuth setup");
  }
  const endpoint = (path: string) => {
    return {
      url: `${upstream.oauth.origin}${path}`,
      network: "internal",
      allowLoopbackHttp: true,
    };
  };
  const oauthSetup = {
    ...publicSetup,
    metadataEndpoint: endpoint("/metadata"),
    authorizationEndpoint: endpoint("/authorize"),
    tokenEndpoint: endpoint("/token"),
    clientId: "shared-client",
    clientSecret: "gmail-app-secret-canary",
  };
  async function create(name = "Gmail Work") {
    const input = {
      origin: "local",
      providerId: provider.providerId,
      revision: provider.revision,
      digest: provider.digest,
      setupId: "rest",
      name,
      account: "unverified fixture account",
      resource: "mailbox-wide fixture grant",
      network: "internal",
      allowPlaintextCredentials: true,
      acknowledgeStale: false,
    };
    const preview = await request("catalog/create/preview", input);
    expect(preview.status).toBe(200);
    const created = await request("catalog/create", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    return created.body;
  }
  async function start(id: string, account = "work") {
    const current = await request(`connections/${id}`);
    const configured = await request(`connections/${id}/oauth/setup`, {
      revision: current.body.revision,
      setup: oauthSetup,
    });
    expect(configured.status, JSON.stringify(configured.body)).toBe(200);
    const started = await request(`connections/${id}/oauth/start`, {
      revision: configured.body.revision,
    });
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const cookie = started.response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const headers = { ...app.headers, Cookie: `${app.cookie}; ${cookie}` };
    upstream.oauth.controls.account = account;
    const callback = await upstream.oauth.callback(
      started.body.authorizationUrl,
    );
    return {
      ...started.body,
      callback,
      headers,
      revision: configured.body.revision,
    };
  }
  async function complete(
    attempt: Awaited<ReturnType<typeof start>>,
    query = attempt.callback.search,
  ) {
    const response = await fetch(
      `${attempt.callback.origin}${attempt.callback.pathname}/complete`,
      {
        method: "POST",
        headers: attempt.headers,
        body: JSON.stringify({ query }),
      },
    );
    const body = await response.json();
    return { status: response.status, body };
  }
  async function authorize(id: string, account = "work") {
    const attempt = await start(id, account);
    const preview = await complete(attempt);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const confirmed = await request(
      `connections/${id}/oauth/confirm`,
      {
        attemptId: attempt.attemptId,
        revision: attempt.revision,
        confirmUnverifiedAccount: true,
      },
      "POST",
      attempt.headers,
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    return { attempt, preview: preview.body, confirmed: confirmed.body };
  }
  async function grant(group: { id: string }, id: string, mode = "all") {
    const current = await request(`access-groups/${group.id}`);
    const saved = await request(
      `access-groups/${group.id}/grants/${id}`,
      { revision: current.body.revision, mode },
      "PUT",
    );
    expect(saved.status).toBe(200);
  }
  async function consumer(page: Page, ids: string[]) {
    const group = await app.group("Gmail access");
    for (const id of ids) {
      await grant(group, id);
    }
    const client = await controlledClient(installation.url);
    const tokens = await client.enroll(page, group.resource, group.password);
    const rpc = (name: string, args: unknown = {}) => {
      return updateRpc(group.resource, tokens.access_token, name, args);
    };
    async function items() {
      const result = await rpc("patchbay.search");
      expect(result.result, JSON.stringify(result)).toBeDefined();
      return itemsSchema.parse(result.result.structuredContent.items);
    }
    async function item(id: string, path: string) {
      const inventory = await items();
      const found = inventory.find((tool) => {
        return (
          tool.connectionId === id &&
          tool.toolName === JSON.stringify(["openapi", "GET", path])
        );
      });
      if (!found) {
        throw new Error(`Missing permitted Gmail operation: ${path}`);
      }
      return found;
    }
    return {
      group,
      client,
      tokens,
      rpc,
      items,
      item,
      call(tool: Awaited<ReturnType<typeof item>>, args: unknown) {
        return rpc("patchbay.call", {
          connectionId: tool.connectionId,
          toolId: tool.toolId,
          definitionFingerprint: tool.definitionFingerprint,
          arguments: args,
        });
      },
    };
  }
  return {
    ...app,
    upstream,
    request,
    released,
    provider,
    definition,
    oauthSetup,
    create,
    start,
    complete,
    authorize,
    grant,
    consumer,
    async signInOwner(page: Page) {
      await page.context().addCookies(
        app.cookie.split("; ").map((pair) => {
          const at = pair.indexOf("=");
          return {
            name: pair.slice(0, at),
            value: pair.slice(at + 1),
            url: installation.url,
          };
        }),
      );
    },
    async restart() {
      await server.stop();
      server = serve();
      await server.ready();
    },
    output() {
      return server.output();
    },
    async close() {
      await server.stop();
      await upstream.close();
    },
  };
}
