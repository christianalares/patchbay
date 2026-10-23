import { once } from "node:events";
import { fileURLToPath } from "node:url";
import type { HttpBindings } from "@hono/node-server";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { OwnerFailure, openInstallation } from "@patchbay/services";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type {} from "../src/request-context.js";
import { readConfiguration } from "./configuration.js";
import { createOwnerAdapter } from "./owner-adapter.js";

async function start() {
  const config = await readConfiguration(process.argv.slice(2), process.env);
  const installation = await openInstallation(config.dataDir);
  try {
    const entryUrl = new URL("../server/server.js", import.meta.url);
    const {
      default: entry,
    }: {
      default: typeof import("@tanstack/react-start/server-entry").default;
    } = await import(entryUrl.href);
    const ownerAuth = createOwnerAdapter(installation, config.origin);
    const app = new Hono<{ Bindings: HttpBindings }>();
    app.onError((error, c) => {
      const failure = isOperationError(error)
        ? error
        : new OperationError(
            "OPERATION_FAILED",
            "The operation could not be completed. Check the installation and try again.",
          );
      const status =
        failure.code === "UNAUTHORIZED" ||
        failure.code === "INVALID_CREDENTIALS"
          ? 401
          : failure.code === "FORBIDDEN"
            ? 403
            : failure.code === "SETUP_COMPLETE"
              ? 409
              : failure.code === "RATE_LIMITED"
                ? 429
                : failure.code === "INPUT_INVALID" ||
                    failure.code === "INVALID_SETUP_CODE"
                  ? 400
                  : 503;
      if (error instanceof OwnerFailure && error.retryAfterSeconds) {
        c.header("Retry-After", String(error.retryAfterSeconds));
      }
      c.header("Cache-Control", "no-store");
      return c.req.path.startsWith("/api/auth/")
        ? c.json({ code: failure.code, message: failure.message }, status)
        : c.json(
            { error: { code: failure.code, message: failure.message } },
            status,
          );
    });
    app.use(async (c, next) => {
      await next();
      if (!c.req.path.startsWith("/assets/")) {
        c.header("Cache-Control", "no-store");
        c.header("Referrer-Policy", "no-referrer");
      }
    });
    app.use(
      bodyLimit({
        maxSize: 16_384,
        onError: (c) =>
          c.json(
            {
              error: {
                code: "INPUT_TOO_LARGE",
                message: "Use a request under 16 KiB.",
              },
            },
            413,
          ),
      }),
    );
    app.use(async (c, next) => {
      if (
        !["/", "/health/ready", "/api/installation/status"].includes(
          c.req.path,
        ) &&
        !c.req.path.startsWith("/assets/") &&
        !c.req.path.startsWith("/_serverFn/")
      ) {
        const authorities = c.env.incoming.rawHeaders.filter(
          (_value, index, entries) =>
            index % 2 === 1 && entries[index - 1]?.toLowerCase() === "host",
        );
        if (authorities.length !== 1) {
          return c.json(
            {
              error: {
                code: "FORBIDDEN",
                message: "Use the configured Patchbay authority.",
              },
            },
            403,
          );
        }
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
    app.all("/api/auth/*", (c) =>
      ownerAuth.handle(c.req.raw, getConnInfo(c).remote.address ?? "unknown"),
    );
    app.get("/api/management/v1/owner", async (c) => {
      const result = await ownerAuth.currentOwner(c.req.raw.headers);
      c.header("Cache-Control", "no-store");
      return c.json(result);
    });
    app.get("/health/ready", (c) => c.json({ ready: true }));
    app.get("/api/installation/status", (c) => {
      c.header("Cache-Control", "no-store");
      return c.json(installation.getStatus());
    });
    app.use(
      "/assets/*",
      serveStatic({
        root: fileURLToPath(new URL("../client", import.meta.url)),
      }),
    );
    app.all("*", (c) =>
      entry.fetch(c.req.raw, {
        context: {
          installation,
          ownerAuth,
          peer: getConnInfo(c).remote.address ?? "unknown",
        },
      }),
    );

    const server = serve({
      fetch: app.fetch,
      hostname: config.host,
      port: config.port,
    });

    const [listenError] = await tryCatch(() => once(server, "listening"));

    if (listenError) {
      throw new OperationError(
        "LISTEN_FAILED",
        "Could not listen on the configured host/port. Stop the process using that port, choose --port, or check --host and local permissions.",
      );
    }

    let shutdownTimer: ReturnType<typeof setTimeout> | undefined;
    const shutdown = () => {
      if (shutdownTimer) {
        return;
      }

      server.close();
      shutdownTimer = setTimeout(() => {
        if ("closeAllConnections" in server) {
          server.closeAllConnections();
        }
      }, 5_000);
      shutdownTimer.unref();
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

    try {
      await once(server, "close");
    } finally {
      clearTimeout(shutdownTimer);
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);
    }
  } finally {
    installation.close();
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
