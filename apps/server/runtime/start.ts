import { once } from "node:events";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import type { HttpBindings } from "@hono/node-server";
import { getRequestListener } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { accessGroupResetSchema } from "@patchbay/contracts";
import { openInstallation } from "@patchbay/services";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { type Context, Hono, type Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import type {} from "../src/request-context.js";
import { createBackupAdapter } from "./backup-adapter.js";
import { createCollaborativeAdapter } from "./collaborative-adapter.js";
import {
  readCollaborativeConfiguration,
  readConfiguration,
} from "./configuration.js";
import { createConsumerAdapter } from "./consumer-adapter.js";
import { createOwnerAdapter } from "./owner-adapter.js";
import { ownerFailure, ownerFailureStatus } from "./owner-failure.js";
import { createPublicBot } from "./public-bot.js";
import { createPublicConsumer } from "./public-consumer.js";
import {
  createUpstreamOAuthAdapter,
  flowBindings,
} from "./upstream-oauth-adapter.js";
import { createWorkspaceConnectionAdapter } from "./workspace-connection-adapter.js";

async function start() {
  const config = await readConfiguration(process.argv.slice(2), process.env);
  const installation = await openInstallation(config.dataDir, {
    upstreamOAuthDevelopment: config.devUpstreamOAuth,
    catalogDevelopment: config.devCatalog,
    slackCliWorkspaceFile: config.slackCliWorkspaceFile,
  });
  if (!installation.operatorSetup) {
    installation.catalog.start();
  }
  if (config.devCatalog) {
    process.stderr.write(
      "Catalog literal-loopback development mode enabled.\n",
    );
  }
  const retention = installation.operatorSetup
    ? undefined
    : setInterval(async () => {
        const [error] = await tryCatch(() => installation.activity.prune());
        if (error) {
          process.stderr.write(
            '{"error":{"code":"ACTIVITY_CLEANUP_FAILED","message":"Activity retention cleanup failed; check installation storage."}}\n',
          );
        }
      }, 60_000);
  retention?.unref();
  try {
    const ingress = config.publicIngress;
    if (ingress?.kind === "bot" && !installation.bots?.exists(ingress.botId)) {
      throw new OperationError(
        "CONFIG_INVALID",
        "The restricted Bot ingress requires an existing Bot in this collaborative installation.",
      );
    }
    const collaborativeConfig = installation.operatorSetup
      ? readCollaborativeConfiguration(config, process.env)
      : null;
    const entryUrl = new URL("../server/server.js", import.meta.url);
    const {
      default: entry,
    }: {
      default: typeof import("@tanstack/react-start/server-entry").default;
    } = await import(entryUrl.href);
    const ownerAuth = createOwnerAdapter(installation, config.origin);
    const collaborativeAuth = collaborativeConfig
      ? installation.authenticateCollaborative(collaborativeConfig)
      : null;
    const consumer = createConsumerAdapter(
      installation,
      config,
      ownerAuth,
      collaborativeAuth && installation.userClients
        ? {
            service: installation.userClients,
            identity: collaborativeAuth,
            cookieSuffix: "_personal",
          }
        : undefined,
    );
    const publicConsumer =
      ingress?.kind === "access-group" ? ingress : undefined;
    let startupComplete = false;
    const publicServer =
      ingress?.kind === "bot"
        ? createPublicBot(installation, ingress, () => startupComplete)
        : createPublicConsumer(installation, config);
    if (config.devConsumerOAuth) {
      process.stderr.write(
        "Consumer OAuth loopback development mode enabled.\n",
      );
    }
    const app = new Hono<{ Bindings: HttpBindings }>();
    const limitDashboardBody = bodyLimit({
      maxSize: 16_384,
      onError: (c) => {
        return c.json(
          {
            error: {
              code: "INPUT_TOO_LARGE",
              message: "Use a request under 16 KiB.",
            },
          },
          413,
        );
      },
    });
    app.onError((error, c) => {
      const failure = ownerFailure(error);
      const status = ownerFailureStatus(failure.code);
      if (failure.retryAfterSeconds) {
        c.header("Retry-After", String(failure.retryAfterSeconds));
      }
      c.header("Cache-Control", "no-store");
      return c.req.path.startsWith("/api/auth/")
        ? c.json({ code: failure.code, message: failure.message }, status)
        : c.json(
            { error: { code: failure.code, message: failure.message } },
            status,
          );
    });
    function dashboard(c: Context<{ Bindings: HttpBindings }>) {
      return entry.fetch(c.req.raw, {
        context: {
          installation,
          collaborativeAuth,
          origin: collaborativeAuth
            ? config.origin
            : ownerAuth.requestOrigin(c.req.raw.headers),
          consumerOrigin: config.origin,
          publicConsumer,
          upstreamOAuthDevelopment: config.devUpstreamOAuth,
          ownerAuth,
          peer: getConnInfo(c).remote.address ?? "unknown",
        },
      });
    }
    async function consumerResource(
      c: Context<{ Bindings: HttpBindings }>,
      next: Next,
    ) {
      const request = c.env.incoming;
      const response = await consumer.fetch(
        c.req.raw,
        request.rawHeaders,
        request.socket.remoteAddress,
        request.url?.split("?")[0],
      );
      if (response) {
        return response;
      }
      await next();
    }
    const publicDashboard = new Hono<{ Bindings: HttpBindings }>();
    publicDashboard.get("/health/ready", (c) => c.json({ ready: true }));
    publicDashboard.get("/api/installation/status", (c) => {
      c.header("Cache-Control", "no-store");
      return c.json(installation.getStatus());
    });
    publicDashboard.use(
      "/assets/*",
      serveStatic({
        root: fileURLToPath(new URL("../client", import.meta.url)),
      }),
    );

    if (collaborativeAuth) {
      app.use(async (c, next) => {
        ownerAuth.assertCanonicalHost(
          c.req.raw.headers,
          c.env.incoming.rawHeaders,
        );
        await next();
        if (!c.req.path.startsWith("/assets/")) {
          c.header(
            "Cache-Control",
            c.req.path === "/mcp" ? "private, no-store" : "no-store",
          );
          c.header("Referrer-Policy", "no-referrer");
        }
      });
      app.use(consumerResource);
      app.use(limitDashboardBody);
      app.route(
        "/",
        createCollaborativeAdapter(collaborativeAuth, config.origin),
      );
      app.route(
        "/",
        createWorkspaceConnectionAdapter(
          installation,
          collaborativeAuth,
          config.origin,
        ),
      );
      app.route(
        "/",
        createUpstreamOAuthAdapter(
          installation,
          { identity: collaborativeAuth, origin: config.origin },
          config.devUpstreamOAuth,
        ),
      );
      app.route("/", publicDashboard);
      app.all("*", (c) => {
        const path = c.req.path.replace(/\/$/, "") || "/";
        if (
          path.startsWith("/_serverFn/") ||
          (c.req.method === "GET" &&
            ([
              "/",
              "/login",
              "/setup",
              "/setup/confirm",
              "/recovery",
              "/recovery/confirm",
              "/workspaces",
              "/clients",
            ].includes(path) ||
              /^\/workspaces\/[^/]+(?:\/invite|\/bots(?:\/[^/]+)?|\/connections(?:\/.*)?)?$/.test(
                path,
              ) ||
              /^\/invitations\/[^/]+$/.test(path)))
        ) {
          return dashboard(c);
        }
        return c.notFound();
      });
    }
    app.use(async (c, next) => {
      ownerAuth.assertRequestHost(c.req.raw.headers, c.env.incoming.rawHeaders);
      await next();
    });
    app.get("/api/management/v1/restore", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      return c.json(installation.restore.status(authority));
    });
    app.post("/api/management/v1/restore/:operation", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input: unknown = await c.req.json();
      const peer = getConnInfo(c).remote.address ?? "unknown";
      if (c.req.param("operation") === "group") {
        return c.json(await installation.restore.group(authority, input, peer));
      }
      if (c.req.param("operation") === "connection") {
        return c.json(
          await installation.restore.connection(authority, input, peer),
        );
      }
      if (c.req.param("operation") === "catalog") {
        return c.json(
          await installation.catalog.reviewRestore(authority, input, peer),
        );
      }
      throw new OperationError(
        "INPUT_INVALID",
        "Choose a documented recovery operation.",
      );
    });
    app.use(async (c, next) => {
      await next();
      if (
        !c.req.path.startsWith("/assets/") ||
        ["/assets/consumer.js", "/assets/consumer.css"].includes(c.req.path)
      ) {
        c.header(
          "Cache-Control",
          c.req.path.startsWith("/mcp/") ? "private, no-store" : "no-store",
        );
        c.header("Referrer-Policy", "no-referrer");
      }
    });
    app.use(consumerResource);
    app.post(
      "/api/management/v1/catalog/local/import",
      bodyLimit({ maxSize: 8 * 1024 * 1024 }),
      async (c) => {
        ownerAuth.assertRequestHost(
          c.req.raw.headers,
          c.env.incoming.rawHeaders,
        );
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const bytes = await c.req.raw.arrayBuffer();
        const [error, document] = await tryCatch(() => {
          return new TextDecoder("utf-8", {
            fatal: true,
            ignoreBOM: true,
          }).decode(bytes);
        });
        if (error) {
          throw new OperationError(
            "INPUT_INVALID",
            "Import strict UTF-8 JSON definition data.",
          );
        }
        const params = new URL(c.req.url).searchParams;
        if (
          [...params.keys()].some(
            (key) => !["providerId", "revision"].includes(key),
          ) ||
          [...params.keys()].some((key) => params.getAll(key).length !== 1)
        ) {
          throw new OperationError(
            "INPUT_INVALID",
            "Supply only the current local Provider ID and revision when editing.",
          );
        }
        const result = await installation.catalog.importLocal(authority, {
          document,
          ...(params.has("providerId")
            ? {
                providerId: params.get("providerId"),
                revision: Number(params.get("revision")),
              }
            : {}),
        });
        return c.json(result);
      },
    );
    app.put(
      "/api/management/v1/connections/:id/openapi",
      bodyLimit({
        maxSize: 4 * 1024 * 1024,
        onError: (c) => {
          return c.json(
            {
              error: {
                code: "INPUT_TOO_LARGE",
                message: "OpenAPI descriptions must be at most 4 MiB.",
              },
            },
            413,
          );
        },
      }),
      async (c) => {
        ownerAuth.assertRequestHost(
          c.req.raw.headers,
          c.env.incoming.rawHeaders,
        );
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const [error, document] = await tryCatch(async () => {
          const bytes = await c.req.raw.arrayBuffer();
          return new TextDecoder("utf-8", {
            fatal: true,
            ignoreBOM: true,
          }).decode(bytes);
        });
        if (error) {
          throw new OperationError(
            "OPENAPI_INVALID",
            "Supply a strict UTF-8 JSON OpenAPI description.",
          );
        }
        const parameters = new URL(c.req.url).searchParams;
        if (
          [...parameters.keys()].length !== 1 ||
          parameters.getAll("revision").length !== 1 ||
          !/^[1-9][0-9]*$/.test(parameters.get("revision") ?? "")
        ) {
          throw new OperationError(
            "INPUT_INVALID",
            "Supply exactly one current Connection revision.",
          );
        }
        const revision = parameters.get("revision");
        const saved = await installation.connections.importOpenapi(authority, {
          id: c.req.param("id"),
          revision: Number(revision),
          document,
        });
        return c.json(saved);
      },
    );
    app.use(limitDashboardBody);
    app.route("/", createBackupAdapter(installation, ownerAuth, config.origin));
    app.route(
      "/",
      createUpstreamOAuthAdapter(
        installation,
        { owner: ownerAuth },
        config.devUpstreamOAuth,
      ),
    );
    app.use(async (c, next) => {
      if (
        !["/", "/health/ready", "/api/installation/status"].includes(
          c.req.path,
        ) &&
        !c.req.path.startsWith("/assets/") &&
        !c.req.path.startsWith("/_serverFn/")
      ) {
        ownerAuth.assertAuthority(c.req.raw.headers);
      }
      await next();
    });
    app.post("/api/owner/setup", async (c) => {
      ownerAuth.assertBrowserMutation(c.req.raw.headers);
      const [error, input] = await tryCatch(() => c.req.json<unknown>());
      if (error) {
        return c.json(
          {
            error: { code: "INPUT_INVALID", message: "Submit a JSON object." },
          },
          400,
        );
      }
      const result = await ownerAuth.setup(
        input,
        c.req.raw.headers,
        getConnInfo(c).remote.address ?? "unknown",
      );
      return c.json(result);
    });
    app.all("/api/auth/*", (c) => {
      return ownerAuth.handle(
        c.req.raw,
        getConnInfo(c).remote.address ?? "unknown",
      );
    });
    app.get("/api/management/v1/owner", async (c) => {
      const result = await ownerAuth.managementOwner(c.req.raw.headers);
      c.header("Cache-Control", "no-store");
      return c.json(result);
    });
    app.post("/api/management/v1/catalog/source/preview", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input: unknown = await c.req.json();
      return c.json(installation.catalog.sourcePreview(authority, input));
    });
    app.post("/api/management/v1/catalog/source", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input: unknown = await c.req.json();
      const configured = await installation.catalog.configure(authority, input);
      return c.json(configured);
    });
    app.post("/api/management/v1/catalog/update/:operation", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input: unknown = await c.req.json();
      const operation = c.req.param("operation");
      if (operation === "preview") {
        const previewedUpdate = await installation.catalog.updatePreview(
          authority,
          input,
        );
        return c.json(previewedUpdate);
      }
      if (operation === "prepare") {
        const origin = ownerAuth.requestOrigin(c.req.raw.headers);
        let oauth: Parameters<typeof installation.catalog.updatePrepare>[3];
        if (
          typeof input === "object" &&
          input !== null &&
          "oauthSetup" in input &&
          !c.req.header("authorization")
        ) {
          const browserAuthority = await ownerAuth.authorizeUpstream(
            c.req.raw.headers,
          );
          oauth = {
            authority: browserAuthority,
            origin,
            development: config.devUpstreamOAuth,
          };
        }
        const cancellation = new AbortController();
        const closed = () => {
          if (!c.env.outgoing.writableEnded) {
            cancellation.abort();
          }
        };
        c.env.outgoing.once("close", closed);
        try {
          const prepared = await installation.catalog.updatePrepare(
            authority,
            input,
            cancellation.signal,
            oauth,
          );
          const { flowProof, ...receipt } = prepared;
          if (flowProof && prepared.authorization) {
            c.header(
              "Set-Cookie",
              `patchbay-upstream-${prepared.authorization.attemptId}=${flowProof}; HttpOnly; SameSite=Lax; Path=/api/; Max-Age=600${origin.startsWith("https:") ? "; Secure" : ""}`,
            );
          }
          return c.json(receipt);
        } finally {
          c.env.outgoing.off("close", closed);
        }
      }
      if (operation === "apply") {
        let oauth: Parameters<typeof installation.catalog.updateApply>[2];
        if (
          typeof input === "object" &&
          input !== null &&
          "oauthAttemptId" in input
        ) {
          const browserAuthority = await ownerAuth.authorizeUpstream(
            c.req.raw.headers,
          );
          oauth = {
            authority: browserAuthority,
            flowBindings: flowBindings(c.req.header("cookie") ?? ""),
          };
        }
        const appliedUpdate = await installation.catalog.updateApply(
          authority,
          input,
          oauth,
        );
        return c.json(appliedUpdate);
      }
      if (operation === "cancel") {
        return c.json(installation.catalog.updateCancel(authority, input));
      }
      throw new OperationError(
        "INPUT_INVALID",
        "Choose preview, prepare, apply or cancel for this provider update.",
      );
    });
    app.post("/api/management/v1/catalog/guidance", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input: unknown = await c.req.json();
      return c.json(
        installation.catalog.guidance(
          authority,
          ownerAuth.requestOrigin(c.req.raw.headers),
          input,
        ),
      );
    });
    app.post("/api/management/v1/catalog/create/preview", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input: unknown = await c.req.json();
      return c.json(installation.catalog.createPreview(authority, input));
    });
    app.post("/api/management/v1/catalog/create", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input: unknown = await c.req.json();
      const created = await installation.catalog.create(authority, input);
      return c.json(created);
    });
    app.post("/api/management/v1/catalog/local/fork", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input: unknown = await c.req.json();
      const forked = await installation.catalog.fork(authority, input);
      return c.json(forked);
    });
    app.post("/api/management/v1/catalog/local/withdraw", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input: unknown = await c.req.json();
      return c.json(installation.catalog.withdrawLocal(authority, input));
    });
    app.get("/api/management/v1/catalog", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      return c.json(installation.catalog.browse(authority));
    });
    app.post("/api/management/v1/catalog/refresh", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const cancellation = new AbortController();
      const closed = () => {
        if (!c.env.outgoing.writableEnded) {
          cancellation.abort();
        }
      };
      c.env.outgoing.once("close", closed);
      try {
        const refreshed = await installation.catalog.refresh(
          authority,
          cancellation.signal,
        );
        return c.json(refreshed);
      } finally {
        c.env.outgoing.off("close", closed);
      }
    });
    app.post("/api/slack-login/client", async (c) => {
      if (
        ["origin", "cookie", "authorization", "sec-fetch-site"].some((name) =>
          c.req.raw.headers.has(name),
        )
      ) {
        throw new OperationError(
          "FORBIDDEN",
          "Use the local Slack connector for this operation.",
        );
      }
      const input = await managementInput(c.req.raw);
      return c.json(
        await installation.slackLogin.client(
          ownerAuth.requestOrigin(c.req.raw.headers),
          input,
        ),
      );
    });
    app.get("/api/management/v1/slack-login/:attemptId", async (c) => {
      const authority = await ownerAuth.authorize(c.req.raw.headers);
      return c.json(
        await installation.slackLogin.status(
          authority,
          ownerAuth.requestOrigin(c.req.raw.headers),
          { attemptId: c.req.param("attemptId") },
        ),
      );
    });
    app.post("/api/management/v1/slack-login/:operation", async (c) => {
      ownerAuth.assertBrowserMutation(c.req.raw.headers);
      const authority = await ownerAuth.authorize(c.req.raw.headers);
      const input = await managementInput(c.req.raw);
      const origin = ownerAuth.requestOrigin(c.req.raw.headers);
      switch (c.req.param("operation")) {
        case "approve":
          return c.json(
            await installation.slackLogin.approve(authority, origin, input),
          );
        case "select":
          return c.json(
            await installation.slackLogin.select(authority, origin, input),
          );
        case "cancel":
          return c.json(
            await installation.slackLogin.cancel(authority, origin, input),
          );
        default:
          throw new OperationError(
            "INPUT_INVALID",
            "Choose approve, select or cancel for Slack sign-in.",
          );
      }
    });
    app.get("/api/management/v1/slack-cli/profiles", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      return c.json(await installation.slackCli.list(authority));
    });
    app.post("/api/management/v1/slack-cli/connect", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input = await managementInput(c.req.raw);
      return c.json(await installation.slackCli.connect(authority, input));
    });
    app.post("/api/management/v1/connections/slack-session", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input = await managementInput(c.req.raw);
      return c.json(
        await installation.connections.importSlackSession(authority, input),
      );
    });
    app.get("/api/management/v1/connections", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      return c.json(installation.connections.list(authority));
    });
    app.get("/api/management/v1/activity", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      const params = new URL(c.req.url).searchParams;
      if (new Set(params.keys()).size !== [...params.keys()].length) {
        throw new OperationError(
          "INPUT_INVALID",
          "Supply each Activity filter once.",
        );
      }
      const result = await installation.activity.list(
        authority,
        Object.fromEntries(params),
      );
      return c.json(result);
    });
    app.get("/api/management/v1/access-groups", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      return c.json(installation.accessGroups.list(authority));
    });
    app.get(
      "/api/management/v1/access-groups/:id/authorizations",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
        );
        return c.json(
          installation.consumer.authorizations(authority, {
            id: c.req.param("id"),
          }),
        );
      },
    );
    app.delete(
      "/api/management/v1/access-groups/:id/authorizations/:authorizationId",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
          true,
        );
        const result = await installation.consumer.revokeAuthorization(
          authority,
          {
            id: c.req.param("id"),
            authorizationId: c.req.param("authorizationId"),
          },
        );
        return c.json(result);
      },
    );
    app.post(
      "/api/management/v1/access-groups/:id/enrollment/reveal",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const input = await managementInput(c.req.raw);
        const result = await installation.consumer.reveal(
          authority,
          {
            ...(typeof input === "object" && input !== null ? input : {}),
            id: c.req.param("id"),
          },
          getConnInfo(c).remote.address ?? "unknown",
        );
        c.header("Cache-Control", "no-store");
        return c.json(result);
      },
    );
    app.post("/api/management/v1/access-groups/:id/access/reset", async (c) => {
      c.header("Cache-Control", "no-store");
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
        true,
      );
      const input = await managementInput(c.req.raw);
      const parsed = accessGroupResetSchema.omit({ id: true }).safeParse(input);
      if (!parsed.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Supply only currentPassword, revision and generation for the selected Access Group.",
        );
      }
      const result = await installation.consumer.resetAccess(
        authority,
        {
          ...parsed.data,
          id: c.req.param("id"),
        },
        getConnInfo(c).remote.address ?? "unknown",
      );
      return c.json(result);
    });
    app.get("/api/management/v1/access-groups/:id", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      return c.json(
        installation.accessGroups.inspect(authority, c.req.param("id")),
      );
    });
    app.post("/api/management/v1/access-groups", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input = await managementInput(c.req.raw);
      const saved = await installation.accessGroups.create(authority, input);
      return c.json(saved);
    });
    app.on(
      ["PATCH", "DELETE"],
      "/api/management/v1/access-groups/:id",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const input = await managementInput(c.req.raw);
        if (typeof input !== "object" || input === null) {
          throw new OperationError(
            "INPUT_INVALID",
            "Submit the current Access Group revision as JSON.",
          );
        }
        const data = { ...input, id: c.req.param("id") };
        const saved =
          c.req.method === "PATCH"
            ? await installation.accessGroups.rename(authority, data)
            : await installation.accessGroups.remove(authority, data);
        return c.json(saved);
      },
    );
    app.on(
      ["PUT", "DELETE"],
      "/api/management/v1/access-groups/:id/grants/:connectionId",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const input = await managementInput(c.req.raw);
        if (typeof input !== "object" || input === null) {
          throw new OperationError(
            "INPUT_INVALID",
            "Submit the current Access Group revision as JSON.",
          );
        }
        const data = {
          ...input,
          id: c.req.param("id"),
          connectionId: c.req.param("connectionId"),
        };
        const saved =
          c.req.method === "PUT"
            ? await installation.accessGroups.grant(authority, data)
            : await installation.accessGroups.removeGrant(authority, data);
        return c.json(saved);
      },
    );
    app.put(
      "/api/management/v1/connections/:id/tools/:toolId/classification",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const input = await managementInput(c.req.raw);
        const result = await installation.toolPolicies.classify(authority, {
          ...(typeof input === "object" && input !== null ? input : {}),
          connectionId: c.req.param("id"),
          toolId: c.req.param("toolId"),
        });
        return c.json(result);
      },
    );
    app.get(
      "/api/management/v1/access-groups/:id/grants/:connectionId/tools",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
        );
        const result = installation.toolPolicies.inventory(authority, {
          id: c.req.param("id"),
          connectionId: c.req.param("connectionId"),
        });
        c.header("Cache-Control", "no-store");
        return c.json(result);
      },
    );
    app.put(
      "/api/management/v1/access-groups/:id/grants/:connectionId/tools",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const input = await managementInput(c.req.raw);
        const result = await installation.toolPolicies.save(authority, {
          ...(typeof input === "object" && input !== null ? input : {}),
          id: c.req.param("id"),
          connectionId: c.req.param("connectionId"),
        });
        return c.json(result);
      },
    );
    app.put(
      "/api/management/v1/access-groups/:id/grants/:connectionId/tools/:toolId",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const input = await managementInput(c.req.raw);
        const result = await installation.toolPolicies.write(authority, {
          ...(typeof input === "object" && input !== null ? input : {}),
          id: c.req.param("id"),
          connectionId: c.req.param("connectionId"),
          toolId: c.req.param("toolId"),
        });
        return c.json(result);
      },
    );
    app.get("/api/management/v1/connections/:id", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      return c.json(
        installation.connections.inspect(authority, c.req.param("id")),
      );
    });
    app.post("/api/management/v1/connections", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input = await managementInput(c.req.raw);
      const saved = await installation.connections.create(authority, input);
      return c.json(saved);
    });
    app.patch("/api/management/v1/connections/:id", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input = await managementInput(c.req.raw);
      if (typeof input !== "object" || input === null) {
        throw new OperationError(
          "INPUT_INVALID",
          "Submit Connection settings as JSON.",
        );
      }
      const saved = await installation.connections.edit(authority, {
        ...input,
        id: c.req.param("id"),
      });
      return c.json(saved);
    });
    app.delete("/api/management/v1/connections/:id", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input = await managementInput(c.req.raw);
      if (
        typeof input !== "object" ||
        input === null ||
        !("revision" in input) ||
        typeof input.revision !== "number"
      ) {
        throw new OperationError(
          "INPUT_INVALID",
          "Submit the current Connection revision.",
        );
      }
      const removed = await installation.connections.remove(
        authority,
        c.req.param("id"),
        input.revision,
      );
      return c.json(removed);
    });
    app.post(
      "/api/management/v1/connections/:id/:operation{credential-scopes|consolidate}",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const input = await managementInput(c.req.raw);
        if (typeof input !== "object" || input === null) {
          throw new OperationError("INPUT_INVALID", "Supply scope settings.");
        }
        const operation = c.req.param("operation");
        const result = await installation.connections[
          operation === "consolidate" ? "consolidate" : "addScope"
        ](authority, { ...input, id: c.req.param("id") });
        return c.json(result);
      },
    );
    app.on(
      ["PATCH", "DELETE"],
      "/api/management/v1/connections/:id/credential-scopes/:scopeId",
      async (c) => {
        const { authority } = await ownerAuth.authorizeManagement(
          c.req.raw.headers,
          true,
        );
        const input = await managementInput(c.req.raw);
        if (typeof input !== "object" || input === null) {
          throw new OperationError("INPUT_INVALID", "Supply scope settings.");
        }
        const result = await installation.connections[
          c.req.method === "DELETE" ? "removeScope" : "replaceScope"
        ](authority, {
          ...input,
          id: c.req.param("id"),
          scopeId: c.req.param("scopeId"),
        });
        return c.json(result);
      },
    );
    app.post("/api/management/v1/connections/:id/probe", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const result = await installation.connections.probe(
        authority,
        c.req.param("id"),
      );
      return c.json(result);
    });
    app.get("/api/management/v1/oauth-clients", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      return c.json(installation.consumer.registrations(authority));
    });
    app.delete("/api/management/v1/oauth-clients/:id", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const result = await installation.consumer.removeRegistration(authority, {
        id: c.req.param("id"),
      });
      return c.json(result);
    });
    app.get("/api/management/v1/credentials", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
      );
      return c.json(installation.management.list(authority));
    });
    app.post("/api/management/v1/credentials", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
      );
      const input = await managementInput(c.req.raw);
      const result = await installation.management.create(
        authority,
        input,
        getConnInfo(c).remote.address ?? "unknown",
      );
      return c.json(result);
    });
    app.post("/api/management/v1/credentials/:id/revoke", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
        true,
      );
      return c.json(
        installation.management.revoke(authority, { id: c.req.param("id") }),
      );
    });
    app.post("/api/management/v1/owner/logout-all", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
        true,
      );
      return c.json(installation.owner.logoutAll(authority));
    });
    app.post("/api/management/v1/owner/change", async (c) => {
      const { authority } = await ownerAuth.authorizeManagement(
        c.req.raw.headers,
        true,
        true,
      );
      const input = await managementInput(c.req.raw);
      const result = await installation.owner.change(
        authority,
        input,
        getConnInfo(c).remote.address ?? "unknown",
      );
      return c.json(result);
    });
    if (!collaborativeAuth) {
      app.route("/", publicDashboard);
      app.all("*", dashboard);
    }

    const honoListener = getRequestListener(app.fetch);
    const server = createServer((request, response) => {
      void consumer.node(request, response).then((handled) => {
        if (!handled) {
          return honoListener(request, response);
        }
      });
    });
    const listeners = [
      ...(publicServer && ingress
        ? [
            {
              server: publicServer,
              port: ingress.port,
              host: "127.0.0.1",
            },
          ]
        : []),
      { server, port: config.port, host: config.host },
    ];
    const closeListeners = async () => {
      for (const listener of listeners) {
        listener.server.closeAllConnections();
        await new Promise<void>((resolve) => {
          listener.server.close(() => resolve());
        });
      }
    };
    const [listenError] = await tryCatch(async () => {
      for (const listener of listeners) {
        listener.server.listen(listener.port, listener.host);
        await once(listener.server, "listening");
      }
    });

    if (listenError) {
      await closeListeners();
      throw new OperationError(
        "LISTEN_FAILED",
        "Could not listen on the configured host/port. Stop the process using that port, change --port or --public-port, or check --host and local permissions.",
      );
    }

    try {
      installation.recordOrigin(config.origin);
      const send = process.send?.bind(process);
      if (send) {
        await new Promise<void>((resolve, reject) => {
          send({ type: "patchbay.ready" }, (error) => {
            if (error) {
              reject(error);
              return;
            }
            resolve();
          });
        });
      }
      startupComplete = true;
    } catch (error) {
      await closeListeners();
      throw error;
    }

    let shutdownTimer: ReturnType<typeof setTimeout> | undefined;
    const shutdown = () => {
      if (shutdownTimer) {
        return;
      }

      installation.backup.stop();
      installation.work.stop();
      installation.tools.closeAdmission();
      installation.catalog.stop();
      for (const listener of listeners) {
        listener.server.close();
      }
      shutdownTimer = setTimeout(() => {
        installation.tools.abortAll();
        installation.connections.stop();
        installation.upstreamOAuth.stop();
        for (const listener of listeners) {
          listener.server.closeAllConnections();
        }
      }, 5_000);
      shutdownTimer.unref();
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

    try {
      await Promise.all(
        listeners.map((listener) => {
          return once(listener.server, "close");
        }),
      );
    } finally {
      clearTimeout(shutdownTimer);
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);
    }
  } finally {
    clearInterval(retention);
    installation.catalog.stop();
    await installation.close();
  }
}

const [error] = await tryCatch(start);
if (error) {
  const failure = isOperationError(error)
    ? error
    : new OperationError(
        "STARTUP_FAILED",
        "Could not start Patchbay. Check the installation configuration and storage.",
      );
  process.stderr.write(
    `${JSON.stringify({ error: { code: failure.code, message: failure.message } })}\n`,
  );
  process.exitCode = 1;
}

async function managementInput(request: Request) {
  const [error, input] = await tryCatch((): Promise<unknown> => request.json());
  if (error) {
    throw new OperationError("INPUT_INVALID", "Submit a valid JSON object.");
  }
  return input;
}
