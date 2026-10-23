import {
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  readRequestBody,
  requireBearerAuth,
} from "@modelcontextprotocol/server";
import type { Installation } from "@patchbay/services";
import { tryCatch } from "@patchbay/utils";
import type Provider from "oidc-provider";
import type { readConfiguration } from "./configuration.js";
import {
  mcpCors,
  registeredOrigins,
  validBrowserOrigin,
} from "./consumer-cors.js";
import {
  consumerAuthMethods as authMethods,
  consumerScopes as scopes,
} from "./consumer-profile.js";
import type { createOwnerAdapter } from "./owner-adapter.js";
export function consumerResourceGroup(
  service: Installation["consumer"],
  origin: string,
  resource: unknown,
) {
  if (typeof resource !== "string" || !resource.startsWith(`${origin}/mcp/`)) {
    return undefined;
  }
  const id = resource.slice(`${origin}/mcp/`.length);
  return /^[a-f0-9-]{36}$/.test(id) && resource === `${origin}/mcp/${id}`
    ? service.currentGroup(id)
    : undefined;
}
export function createConsumerResource(
  service: Installation["consumer"],
  config: Awaited<ReturnType<typeof readConfiguration>>,
  provider: Provider,
  ownerAuth: ReturnType<typeof createOwnerAdapter>,
) {
  const issuer = `${config.origin}/oauth`;
  const enabled = config.origin.startsWith("https:") || config.devConsumerOAuth;
  const mcp = createMcpHandler(
    () => new McpServer({ name: "Patchbay", version: "0.1.0" }),
    { legacy: "stateless" },
  );
  return async (request: Request, rawHeaders?: readonly string[]) => {
    const path = new URL(request.url).pathname;
    const match =
      /^\/(?:mcp\/|\.well-known\/oauth-protected-resource\/mcp\/)([a-f0-9-]{36})$/.exec(
        path,
      );
    const issuerMetadata =
      path === "/.well-known/oauth-authorization-server/oauth";
    if (!match && !issuerMetadata) {
      return undefined;
    }
    ownerAuth.assertCanonicalHost(request.headers, rawHeaders);
    if (!enabled) {
      return Response.json(
        {
          error: {
            code: "CONSUMER_HTTPS_REQUIRED",
            message:
              "Configure HTTPS for consumer OAuth; local development requires --dev-consumer-oauth.",
          },
        },
        { status: 503 },
      );
    }
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    };
    if (
      request.method !== "GET" &&
      request.method !== "HEAD" &&
      (issuerMetadata || path.startsWith("/.well-known/"))
    ) {
      return new Response(null, {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    }
    if (issuerMetadata) {
      return Response.json(
        {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          registration_endpoint: `${issuer}/register`,
          revocation_endpoint: `${issuer}/revoke`,
          jwks_uri: `${issuer}/jwks`,
          scopes_supported: scopes,
          response_types_supported: ["code"],
          response_modes_supported: ["query"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          token_endpoint_auth_methods_supported: authMethods,
          revocation_endpoint_auth_methods_supported: authMethods,
          code_challenge_methods_supported: ["S256"],
          authorization_response_iss_parameter_supported: true,
        },
        { headers: cors },
      );
    }
    const id = match?.[1] ?? "";
    if (!service.currentGroup(id)) {
      return Response.json({ error: "not_found" }, { status: 404 });
    }
    const resource = `${config.origin}/mcp/${id}`;
    const resourceMetadataUrl = `${config.origin}/.well-known/oauth-protected-resource/mcp/${id}`;
    if (path.startsWith("/.well-known/")) {
      return Response.json(
        {
          resource,
          authorization_servers: [issuer],
          bearer_methods_supported: ["header"],
          scopes_supported: ["mcp"],
        },
        { headers: cors },
      );
    }
    const origin = request.headers.get("origin");
    if (request.method === "OPTIONS") {
      if (
        !origin ||
        !validBrowserOrigin(origin) ||
        (origin !== config.origin && !registeredOrigins(service).has(origin))
      ) {
        return Response.json({ error: "access_denied" }, { status: 403 });
      }
      const requested =
        request.headers
          .get("access-control-request-headers")
          ?.toLowerCase()
          .split(",")
          .map((name) => name.trim()) ?? [];
      const allowed = mcpCors(origin)
        ["Access-Control-Allow-Headers"].toLowerCase()
        .split(", ");
      if (requested.some((name) => !allowed.includes(name))) {
        return Response.json({ error: "access_denied" }, { status: 403 });
      }
      return new Response(null, { status: 204, headers: mcpCors(origin) });
    }
    const gate = requireBearerAuth({
      verifier: {
        async verifyAccessToken(token) {
          const value = await provider.AccessToken.find(token);
          const authorization =
            value?.grantId && service.binding(value.grantId);
          if (
            !value ||
            !authorization ||
            value.aud !== resource ||
            authorization.resource !== resource ||
            !value.exp ||
            !Number.isFinite(value.exp) ||
            value.exp <= Date.now() / 1000 ||
            value.clientId !== authorization.clientId
          ) {
            throw new OAuthError(
              OAuthErrorCode.InvalidToken,
              "Enroll this client for the selected MCP resource.",
            );
          }
          return {
            token,
            clientId: value.clientId,
            scopes: value.scope?.split(" ") ?? [],
            expiresAt: value.exp,
            resource: new URL(resource),
            extra: { authorizationId: authorization.id },
          };
        },
      },
      requiredScopes: ["mcp"],
      expectedResource: new URL(resource),
      resourceMetadataUrl,
    });
    const authInfo = await gate(request);
    if (authInfo instanceof Response) {
      if (
        origin &&
        validBrowserOrigin(origin) &&
        (origin === config.origin || registeredOrigins(service).has(origin))
      ) {
        for (const [name, value] of Object.entries(mcpCors(origin))) {
          authInfo.headers.set(name, value);
        }
      }
      return authInfo;
    }
    if (
      origin !== null &&
      (!validBrowserOrigin(origin) ||
        (origin !== config.origin &&
          !registeredOrigins(service, authInfo.clientId).has(origin)))
    ) {
      return Response.json({ error: "access_denied" }, { status: 403 });
    }
    let parsedBody: unknown;
    if (request.method === "POST") {
      let deadline: ReturnType<typeof setTimeout> | undefined;
      const [readError, body] = await tryCatch(() =>
        Promise.race([
          readRequestBody(request, 262144),
          new Promise<never>((_resolve, reject) => {
            deadline = setTimeout(
              () => reject(new Error("Body deadline")),
              5000,
            );
          }),
        ]),
      );
      clearTimeout(deadline);
      if (readError) {
        return Response.json({ error: "invalid_request" }, { status: 408 });
      }
      if (body.tooLarge) {
        return Response.json({ error: "request_too_large" }, { status: 413 });
      }
      const [parseError, value] = await tryCatch((): unknown =>
        JSON.parse(body.text),
      );
      if (parseError || Array.isArray(value)) {
        return Response.json({ error: "invalid_request" }, { status: 400 });
      }
      parsedBody = value;
    }
    const response = await mcp.fetch(request, {
      authInfo,
      ...(request.method === "POST" ? { parsedBody } : {}),
    });
    if (origin) {
      for (const [name, value] of Object.entries(mcpCors(origin))) {
        response.headers.set(name, value);
      }
    }
    return response;
  };
}
