import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { openInstallation } from "@patchbay/services";
import { OperationError, tryCatch } from "@patchbay/utils";
import { Hono } from "hono";
import type {} from "../src/request-context.js";
import { readConfiguration } from "./configuration.js";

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
    const app = new Hono();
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
    app.all("*", (c) => entry.fetch(c.req.raw, { context: { installation } }));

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
  const failure =
    error instanceof OperationError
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
