import type { HttpBindings } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Installation } from "@patchbay/services";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { Hono } from "hono";
import type { OwnerAdapter } from "./owner-adapter.js";

export function createBackupAdapter(
  installation: Installation,
  owner: OwnerAdapter,
  origin: string,
) {
  const app = new Hono<{ Bindings: HttpBindings }>();
  app.post("/api/management/v1/backup/export", async (c) => {
    owner.assertCanonicalHost(c.req.raw.headers, c.env.incoming.rawHeaders);
    if (!c.req.raw.headers.has("authorization")) {
      throw new OperationError(
        "UNAUTHORIZED",
        "Online backup requires a Management Credential and current Owner password.",
      );
    }
    const authorization = await owner.authorizeManagement(
      c.req.raw.headers,
      true,
    );
    const input: unknown = await c.req.json();
    const cancellation = new AbortController();
    const closed = () => {
      if (!c.env.outgoing.writableEnded) {
        cancellation.abort();
      }
    };
    c.env.outgoing.once("close", closed);
    try {
      const artifact = await installation.backup.online(
        authorization,
        input,
        getConnInfo(c).remote.address ?? "unknown",
        origin,
        cancellation.signal,
      );
      const iterator = artifact.bytes();
      let cleanupTask: Promise<void> | undefined;
      const cleanup = () => {
        cleanupTask ??= (async () => {
          c.env.outgoing.off("close", closed);
          artifact.signal.removeEventListener("abort", abort);
          await iterator.return(undefined);
          await artifact.dispose();
        })();
        return cleanupTask;
      };
      const abort = () => {
        c.env.outgoing.destroy();
        void reportCleanup(cleanup);
      };
      artifact.signal.addEventListener("abort", abort, { once: true });
      c.env.outgoing.once("finish", () => {
        void reportCleanup(cleanup);
      });
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const next = await iterator.next();
            if (next.done) {
              controller.close();
            } else {
              controller.enqueue(next.value);
            }
          } catch {
            controller.error(new Error("Backup transfer did not complete."));
            await reportCleanup(cleanup);
          }
        },
        async cancel() {
          cancellation.abort();
          await reportCleanup(cleanup);
        },
      });
      c.header("Cache-Control", "no-store");
      c.header("Content-Type", "application/octet-stream");
      c.header("Content-Length", String(artifact.receipt.byteCount));
      c.header("X-Patchbay-Export-Id", artifact.receipt.exportId);
      c.header("X-Patchbay-Snapshot-Time", artifact.receipt.snapshotTime);
      return c.body(body);
    } catch (error) {
      c.env.outgoing.off("close", closed);
      if (isOperationError(error) && error.code === "BACKUP_CLEANUP_REQUIRED") {
        reportCleanupFailure();
      }
      throw error;
    }
  });
  return app;
}

async function reportCleanup(cleanup: () => Promise<void>) {
  const [error] = await tryCatch(cleanup);
  if (error) {
    reportCleanupFailure();
  }
}
function reportCleanupFailure() {
  process.stderr.write(
    '{"error":{"code":"BACKUP_CLEANUP_REQUIRED","message":"Private backup staging could not be removed. Inspect the private installation directory; preserve any delivered encrypted backup."}}\n',
  );
}
