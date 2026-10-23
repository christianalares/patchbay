import { generateKeyPairSync, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  readRequestBody,
  requireBearerAuth,
} from "@modelcontextprotocol/server";
import { oauthClientRegistrationSchema } from "@patchbay/contracts";
import type { Installation } from "@patchbay/services";
import { isOperationError, tryCatch } from "@patchbay/utils";
import Provider, {
  type AdapterPayload,
  errors,
  interactionPolicy,
} from "oidc-provider";
import { z } from "zod";
import type { readConfiguration } from "./configuration.js";
import { consumerBody } from "./consumer-body.js";
import {
  mcpCors,
  registeredOrigins,
  validBrowserOrigin,
} from "./consumer-cors.js";
import { consumerInteractions } from "./consumer-interactions.js";
import type { createOwnerAdapter } from "./owner-adapter.js";
import { ownerFailure, ownerFailureStatus } from "./owner-failure.js";

const object = z.record(z.string(), z.unknown());
const payloadSchema = object;
const keySchema = z.object({
  keys: z.array(z.record(z.string(), z.unknown())),
  cookies: z.array(z.string()),
});
const scopes = ["mcp", "offline_access"];
const authMethods = [
  "none",
  "client_secret_basic",
  "client_secret_post",
] as const;
const day = 86400;

export function createConsumerAdapter(
  installation: Installation,
  config: Awaited<ReturnType<typeof readConfiguration>>,
  ownerAuth: ReturnType<typeof createOwnerAdapter>,
) {
  const service = installation.consumer;
  const issuer = `${config.origin}/oauth`;
  service.configure(issuer);
  const development =
    config.devConsumerOAuth && new URL(config.origin).protocol === "http:";
  const enabled = config.origin.startsWith("https:") || config.devConsumerOAuth;
  const peers = new WeakMap<IncomingMessage, string>();
  const records = service.records;
  const bodies = new WeakMap<IncomingMessage, unknown>();
  const storedKeys = records.get("Keys", issuer);
  if (
    !storedKeys &&
    ["Client", "Grant", "Session", "BrowserBundle"].some(
      (model) => records.list(model).length > 0,
    )
  ) {
    throw new Error(
      "Consumer protocol keys are missing. Restore the installation state before serving.",
    );
  }
  const keys = storedKeys
    ? keySchema.parse(storedKeys)
    : (() => {
        const privateKey = generateKeyPairSync("rsa", {
          modulusLength: 2048,
        }).privateKey.export({ format: "jwk" });
        const value = {
          keys: [
            {
              ...privateKey,
              kid: randomBytes(16).toString("hex"),
              alg: "RS256",
              use: "sig",
            },
          ],
          cookies: [randomBytes(32).toString("base64url")],
        };
        records.set("Keys", issuer, value);
        return value;
      })();
  function resourceGroup(resource: unknown) {
    if (
      typeof resource !== "string" ||
      !resource.startsWith(`${config.origin}/mcp/`)
    ) {
      return undefined;
    }
    const id = resource.slice(`${config.origin}/mcp/`.length);
    return /^[a-f0-9-]{36}$/.test(id) &&
      resource === `${config.origin}/mcp/${id}`
      ? service.currentGroup(id)
      : undefined;
  }
  function usable(
    model: string,
    id: string,
    value: AdapterPayload | undefined,
  ) {
    if (!value) {
      return undefined;
    }
    const grantId = model === "Grant" ? id : value.grantId;
    if (grantId && !service.binding(grantId)) {
      return undefined;
    }
    if (
      ["AccessToken", "RefreshToken", "AuthorizationCode"].includes(model) &&
      !grantId
    ) {
      return undefined;
    }
    if (value.accountId && !service.groupForAccount(value.accountId)) {
      return undefined;
    }
    return value;
  }
  const policy = interactionPolicy.base();
  const loginPrompt = policy.get("login");
  const consentPrompt = policy.get("consent");
  if (!loginPrompt || !consentPrompt) {
    throw new Error("Missing library interaction policy");
  }
  loginPrompt.checks.add(
    new interactionPolicy.Check(
      "group_proof",
      "Group enrollment proof is required",
      (ctx) => !ctx.oidc.result?.login,
    ),
  );
  consentPrompt.checks.add(
    new interactionPolicy.Check(
      "fresh_grant",
      "Explicit continuing-delegation consent is required",
      (ctx) => !ctx.oidc.result?.consent,
    ),
  );
  function remaining(grantId: string | undefined, maximum: number) {
    const saved = grantId && service.binding(grantId);
    return saved
      ? Math.max(
          0,
          Math.min(maximum, Math.floor((saved.expiresAt - Date.now()) / 1000)),
        )
      : 0;
  }
  const provider = new Provider(issuer, {
    adapter: (model) => ({
      async upsert(id, payload, expiresIn) {
        if (
          model !== "Grant" &&
          payload.grantId &&
          !service.binding(payload.grantId)
        ) {
          throw new errors.InvalidGrant("Authorization is no longer available");
        }
        if (model === "Client") {
          service.pruneRegistrations();
          const active = service.activeClientIds();
          if (
            records
              .list("Client")
              .filter(
                (client) =>
                  typeof client.client_id === "string" &&
                  !active.has(client.client_id),
              ).length >= 1000
          ) {
            throw Object.assign(
              new errors.TemporarilyUnavailable(
                "Registration capacity reached. Ask the Owner to remove unused registrations.",
              ),
              { status: 503, statusCode: 503 },
            );
          }
          records.set(model, id, {
            ...payload,
            patchbayCreatedAt: Date.now(),
            patchbayUnreferencedAt: Date.now(),
          });
        } else {
          records.set(model, id, payload, expiresIn);
        }
      },
      async find(id) {
        if (model === "Client") {
          service.pruneRegistrations();
        }
        const value = records.get(model, id);
        return usable(
          model,
          id,
          value ? payloadSchema.parse(value) : undefined,
        );
      },
      async findByUid(uid) {
        const value = records.byUid(model, uid);
        return value
          ? usable(model, String(value.jti ?? ""), payloadSchema.parse(value))
          : undefined;
      },
      async findByUserCode() {
        return undefined;
      },
      async consume(id) {
        records.consume(model, id);
      },
      async destroy(id) {
        if (model === "Grant") {
          service.revoke(id);
        } else {
          records.remove(model, id);
        }
      },
      async revokeByGrantId(id) {
        service.revoke(id);
      },
    }),
    routes: {
      authorization: "/authorize",
      token: "/token",
      registration: "/register",
      revocation: "/revoke",
    },
    clientBasedCORS: (_ctx, origin, client) =>
      validBrowserOrigin(origin) &&
      (origin === config.origin ||
        (client.redirectUris ?? []).some(
          (redirect) => new URL(redirect).origin === origin,
        )),
    clockTolerance: 0,
    scopes,
    responseTypes: ["code"],
    clientAuthMethods: [...authMethods],
    cookies: {
      keys: keys.cookies.map(service.cookieKey),
      names: {
        session: "pb_consumer_session",
        interaction: "pb_consumer_interaction",
        resume: "pb_consumer_resume",
      },
      short: { httpOnly: true, sameSite: "lax", secure: !development },
      long: { httpOnly: true, sameSite: "lax", secure: !development },
    },
    jwks: { keys: keys.keys },
    pkce: { required: () => true },
    features: {
      devInteractions: { enabled: false },
      userinfo: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      registration: { enabled: true, issueRegistrationAccessToken: false },
      registrationManagement: { enabled: false },
      clientIdMetadataDocument: { enabled: false },
      requestObjects: { enabled: false },
      resourceIndicators: {
        enabled: true,
        getResourceServerInfo: async (ctx, resource) => {
          if (!resourceGroup(resource)) {
            throw new errors.InvalidTarget(
              "Use an available exact group MCP resource",
            );
          }
          const grantId =
            ctx.oidc.entities.Grant?.jti ??
            ctx.oidc.entities.AuthorizationCode?.grantId ??
            ctx.oidc.entities.RefreshToken?.grantId;
          return {
            scope: "mcp",
            audience: resource,
            accessTokenFormat: "opaque",
            accessTokenTTL: grantId ? remaining(grantId, 300) : 300,
          };
        },
      },
      revocation: {
        enabled: true,
        allowedPolicy: async (_ctx, client, token) =>
          client.clientId === token.clientId,
      },
    },
    interactions: {
      policy,
      url: (_ctx, interaction) => `/oauth/interaction/${interaction.uid}`,
    },
    findAccount: async (_ctx, id) =>
      service.groupForAccount(id)
        ? { accountId: id, claims: async () => ({ sub: id }) }
        : undefined,
    loadExistingGrant: async (ctx) => {
      const id = ctx.oidc.result?.consent?.grantId;
      return id && service.binding(id) ? provider.Grant.find(id) : undefined;
    },
    issueRefreshToken: async (_ctx, client, code) =>
      client.grantTypeAllowed("refresh_token") &&
      !!code.grantId &&
      !!service.binding(code.grantId),
    expiresWithSession: () => false,
    rotateRefreshToken: true,
    revokeGrantPolicy: () => true,
    ttl: {
      AccessToken: (_ctx, token) => remaining(token.grantId, 300),
      AuthorizationCode: (_ctx, token) => remaining(token.grantId, 60),
      RefreshToken: (_ctx, token) => remaining(token.grantId, 30 * day),
      Grant: 365 * day,
      Interaction: 600,
      Session: 7 * day,
    },
    renderError: async (ctx, out) => {
      ctx.type = "application/json";
      ctx.body = {
        error: out.error,
        error_description:
          "The authorization request could not be completed. Check the client settings and start again.",
      };
    },
  });
  provider.proxy = true;
  provider.silent = true;
  // Installed in this order: bounded read, mutation queue, validated profile, provider router.
  provider.use(async (ctx, next) => {
    ctx.set("Cache-Control", "no-store");
    // A no-referrer navigation form serializes Origin as null in Chromium.
    // Only the library's same-origin resume document needs this bounded exception.
    ctx.set(
      "Referrer-Policy",
      /^\/authorize\/[^/]+$/.test(ctx.path) ? "same-origin" : "no-referrer",
    );
    ctx.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    const [error] = await tryCatch(async () => {
      if (
        ["/token", "/register", "/revoke"].includes(ctx.path) &&
        ctx.get("origin")
      ) {
        if (!validBrowserOrigin(ctx.get("origin"))) {
          ctx.status = 403;
          ctx.body = { error: "access_denied" };
          return;
        }
        if (ctx.method === "OPTIONS") {
          const requested = ctx
            .get("access-control-request-headers")
            .toLowerCase()
            .split(",")
            .map((name) => name.trim())
            .filter(Boolean);
          if (
            ctx.get("access-control-request-method") !== "POST" ||
            requested.some(
              (name) => !["authorization", "content-type"].includes(name),
            )
          ) {
            ctx.status = 403;
            ctx.body = { error: "access_denied" };
            return;
          }
          ctx.set("Access-Control-Allow-Origin", ctx.get("origin"));
          ctx.set("Vary", "Origin");
          ctx.set("Access-Control-Allow-Methods", "POST, OPTIONS");
          ctx.set(
            "Access-Control-Allow-Headers",
            "Authorization, Content-Type",
          );
          ctx.status = 204;
          return;
        }
      }
      if (ctx.method === "POST") {
        const body = await consumerBody(ctx.req);
        bodies.set(ctx.req, body);
        Object.defineProperty(ctx.req, "body", {
          value: body,
          configurable: true,
        });
        Object.defineProperty(ctx.request, "body", {
          value: body,
          configurable: true,
        });
      }
      await next();
    });
    if (error) {
      const code = isOperationError(error) ? error.code : "invalid_request";
      ctx.status =
        code === "CONSUMER_BODY_TOO_LARGE"
          ? 413
          : code === "CONSUMER_BODY_TIMEOUT"
            ? 408
            : code === "CONSUMER_RATE_LIMITED"
              ? 429
              : error instanceof errors.OIDCProviderError
                ? error.status
                : isOperationError(error) &&
                    code !== "CONSUMER_BODY_INVALID" &&
                    code !== "INVALID_ENROLLMENT"
                  ? 503
                  : error instanceof SyntaxError ||
                      error instanceof z.ZodError ||
                      isOperationError(error)
                    ? 400
                    : 503;
      if ([408, 413].includes(ctx.status)) {
        ctx.set("Connection", "close");
        ctx.res.once("finish", () => ctx.req.destroy());
      }
      if (code === "CONSUMER_BUSY") {
        ctx.set("Retry-After", "1");
      }
      if (ctx.status === 429) {
        ctx.set("Retry-After", "3600");
      }
      ctx.body = {
        error:
          ctx.status === 429 || code === "CONSUMER_BUSY"
            ? "temporarily_unavailable"
            : error instanceof errors.OIDCProviderError
              ? error.error
              : ctx.status === 503
                ? "server_error"
                : "invalid_request",
        error_description:
          "The request cannot be completed. Check its format or retry later.",
      };
    }
  });
  provider.use(async (_ctx, next) => {
    await service.coordinator.run(next);
  });
  provider.use(
    consumerInteractions(
      provider,
      service,
      config.origin,
      development,
      (request) => bodies.get(request),
      (request) => peers.get(request) ?? "unknown",
    ),
  );
  provider.use(async (ctx, next) => {
    const peer = peers.get(ctx.req) ?? "unknown";
    if (
      (ctx.path === "/authorize" || /^\/authorize\/[^/]+$/.test(ctx.path)) &&
      ctx.method !== "GET"
    ) {
      ctx.status = 405;
      ctx.set("Allow", "GET");
      ctx.body = { error: "invalid_request" };
      return;
    }
    if (ctx.method === "GET" && ctx.path === "/authorize") {
      service.reserve("authorize", peer);
      const params = new URLSearchParams(ctx.querystring);
      const scope = params.get("scope")?.split(" ") ?? [];
      if (
        params.getAll("resource").length !== 1 ||
        !resourceGroup(params.get("resource")) ||
        !scope.includes("mcp") ||
        scope.some((item) => !scopes.includes(item)) ||
        params.get("response_type") !== "code" ||
        params.get("code_challenge_method") !== "S256" ||
        (params.has("response_mode") &&
          params.get("response_mode") !== "query") ||
        params.has("request") ||
        params.has("request_uri")
      ) {
        ctx.status = 400;
        ctx.body = {
          error: "invalid_request",
          error_description:
            "Use one exact MCP resource, code, mcp scope, and S256 PKCE.",
        };
        return;
      }
    }
    if (
      ctx.method === "POST" &&
      ["/token", "/revoke", "/register"].includes(ctx.path)
    ) {
      service.reserve(
        ctx.path === "/register"
          ? "register"
          : ctx.path === "/token"
            ? "token"
            : "revoke",
        peer,
      );
      const body = object.parse(bodies.get(ctx.req));
      if (
        ctx.path === "/token" &&
        (typeof body.resource !== "string" ||
          !resourceGroup(body.resource) ||
          (body.scope !== undefined &&
            (typeof body.scope !== "string" ||
              body.scope.split(" ").some((item) => !scopes.includes(item)))))
      ) {
        ctx.status = 400;
        ctx.body = {
          error: "invalid_target",
          error_description: "Supply exactly one original group MCP resource.",
        };
        return;
      }
      if (ctx.path === "/register") {
        validateRegistration(body);
      }
    }
    if (
      ctx.path === "/session/end/confirm" &&
      ctx.method === "POST" &&
      (ctx.get("origin") !== config.origin ||
        ctx.get("sec-fetch-site") === "cross-site")
    ) {
      ctx.status = 403;
      ctx.body = { error: "access_denied" };
      return;
    }
    if (ctx.path.startsWith("/interaction/")) {
      ctx.status = 404;
      return;
    }
    if (
      ![
        "/authorize",
        "/token",
        "/register",
        "/revoke",
        "/jwks",
        "/session/end/confirm",
      ].includes(ctx.path) &&
      !/^\/authorize\/[^/]+$/.test(ctx.path)
    ) {
      ctx.status = 404;
      return;
    }
    await next();
  });
  const callback = provider.callback();
  const mcp = createMcpHandler(
    () => new McpServer({ name: "Patchbay", version: "0.1.0" }),
    { legacy: "stateless" },
  );
  return {
    async node(request: IncomingMessage, response: ServerResponse) {
      const path = request.url?.split("?")[0] ?? "";
      const preregistration =
        path === "/api/management/v1/oauth-clients" &&
        request.method === "POST";
      if (!path.startsWith("/oauth/") && !preregistration) {
        return false;
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) {
        if (typeof value === "string") {
          headers.set(name, value);
        }
      }
      const [error] = await tryCatch(async () => {
        ownerAuth.assertCanonicalHost(headers, request.rawHeaders);
        if (!enabled) {
          response.writeHead(503, { "Content-Type": "application/json" }).end(
            JSON.stringify({
              error: {
                code: "CONSUMER_HTTPS_REQUIRED",
                message:
                  "Configure an HTTPS origin for consumer OAuth, or use the loopback-only --dev-consumer-oauth flag for local development.",
              },
            }),
          );
          return;
        }
        if (preregistration) {
          await ownerAuth.authorizeManagement(headers, true);
          delete request.headers.authorization;
          delete request.headers.cookie;
        }
        peers.set(request, request.socket.remoteAddress ?? "unknown");
        for (const name of Object.keys(request.headers)) {
          if (name === "forwarded" || name.startsWith("x-forwarded-")) {
            delete request.headers[name];
          }
        }
        request.headers["x-forwarded-proto"] = new URL(
          config.origin,
        ).protocol.slice(0, -1);
        Object.defineProperty(request, "originalUrl", {
          value: request.url,
          configurable: true,
        });
        request.url = preregistration
          ? "/register"
          : request.url?.slice("/oauth".length);
        callback(request, response);
      });
      if (error && !response.headersSent) {
        const failure = ownerFailure(error);
        response
          .writeHead(ownerFailureStatus(failure.code), {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          })
          .end(
            JSON.stringify(
              preregistration
                ? { error: { code: failure.code, message: failure.message } }
                : { error: "access_denied" },
            ),
          );
      }
      return true;
    },
    async fetch(request: Request, rawHeaders?: readonly string[]) {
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
    },
    provider,
  };
}

function validateRegistration(body: Record<string, unknown>) {
  if (!oauthClientRegistrationSchema.safeParse(body).success) {
    throw new errors.InvalidClientMetadata(
      "Use the supported client registration profile",
    );
  }
}
