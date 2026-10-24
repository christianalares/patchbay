import { once } from "node:events";
import { createServer, request } from "node:http";

export async function consumerGateway(backend: string) {
  const requests: {
    path: string;
    method: string;
    grantType: string | null;
    authorization: string | undefined;
    body: string;
  }[] = [];
  const controls: {
    token?: "lost" | "error";
    mcp?: number | "lost" | "header";
    resource?: string;
    issuer?: string;
    endpoint?: string;
    installationId?: string;
    redirect?: string;
    holdToken?: boolean;
    tokenType?: string;
    registrationClientId?: string;
  } = {};
  const held: (() => void)[] = [];
  const server = createServer(async (incoming, outgoing) => {
    let body = "";
    for await (const chunk of incoming) {
      body += chunk;
    }
    const path = incoming.url ?? "/";
    requests.push({
      path,
      method: incoming.method ?? "GET",
      grantType: new URLSearchParams(body).get("grant_type"),
      authorization: incoming.headers.authorization,
      body,
    });
    if (controls.redirect && path.startsWith("/mcp/")) {
      outgoing.writeHead(307, { Location: controls.redirect }).end();
      return;
    }
    if (path === "/oauth/token" && controls.token === "error") {
      outgoing.writeHead(400, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          error: "invalid_grant",
          error_description: "token-error-secret-canary",
        }),
      );
      return;
    }
    const upstream = request(
      new URL(path, backend),
      { method: incoming.method, headers: incoming.headers },
      async (response) => {
        let bytes = "";
        for await (const chunk of response) {
          bytes += chunk;
        }
        if (path === "/oauth/token" && controls.holdToken) {
          await new Promise<void>((resolve) => {
            held.push(resolve);
          });
        }
        if (
          (path === "/oauth/token" && controls.token === "lost") ||
          (path.startsWith("/mcp/") &&
            body.includes('"patchbay.call"') &&
            controls.mcp === "lost")
        ) {
          outgoing.destroy();
          return;
        }
        if (
          path.startsWith("/mcp/") &&
          body.includes('"patchbay.call"') &&
          typeof controls.mcp === "number"
        ) {
          outgoing
            .writeHead(controls.mcp, {
              "Content-Type": "application/json",
              "WWW-Authenticate":
                'Bearer error="insufficient_scope", scope="mcp widened"',
            })
            .end("mcp-error-secret-canary");
          return;
        }
        if (
          path.startsWith("/mcp/") &&
          body.includes('"patchbay.call"') &&
          controls.mcp === "header"
        ) {
          const envelope = JSON.parse(body);
          outgoing.writeHead(200, { "Content-Type": "application/json" }).end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: envelope.id,
              error: { code: -32020, message: "mcp-error-secret-canary" },
            }),
          );
          return;
        }
        if (path === "/api/installation/status" && controls.installationId) {
          const status = JSON.parse(bytes);
          status.installationId = controls.installationId;
          bytes = JSON.stringify(status);
        }
        if (
          path === "/oauth/token" &&
          controls.tokenType &&
          response.statusCode === 200
        ) {
          const tokens = JSON.parse(bytes);
          tokens.token_type = controls.tokenType;
          bytes = JSON.stringify(tokens);
        }
        if (
          path === "/oauth/register" &&
          controls.registrationClientId &&
          response.statusCode === 201
        ) {
          const registration = JSON.parse(bytes);
          registration.client_id = controls.registrationClientId;
          bytes = JSON.stringify(registration);
        }
        if (path.startsWith("/.well-known/") && response.statusCode === 200) {
          const metadata = JSON.parse(bytes);
          if (controls.resource && metadata.resource) {
            metadata.resource = controls.resource;
          }
          if (controls.issuer && metadata.issuer) {
            metadata.issuer = controls.issuer;
          }
          if (controls.endpoint && metadata.token_endpoint) {
            metadata.token_endpoint = controls.endpoint;
          }
          bytes = JSON.stringify(metadata);
        }
        const headers = { ...response.headers };
        delete headers["content-length"];
        delete headers["transfer-encoding"];
        outgoing.writeHead(response.statusCode ?? 502, headers).end(bytes);
      },
    );
    upstream.on("error", () => {
      outgoing.writeHead(502).end();
    });
    upstream.end(body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Gateway unavailable");
  }
  return {
    origin: `http://127.0.0.1:${address.port}`,
    requests,
    controls,
    held,
    release() {
      for (const release of held.splice(0)) {
        release();
      }
    },
    async close() {
      for (const release of held.splice(0)) {
        release();
      }
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
