import { fork } from "node:child_process";
import {
  createCipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { once } from "node:events";
import { createReadStream, existsSync } from "node:fs";
import { mkdtemp, open, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { backupExportSchema } from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import Database from "better-sqlite3";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import { verifyInstallationKey } from "./installation-key.js";
import { acquireInstallationLock } from "./installation-lock.js";
import {
  incompleteState,
  readPublication,
  verifyPublicationIdentity,
} from "./installation-publication.js";
import { verifyMigrationHistory } from "./migrations.js";
import type { createOwnerService, OwnerAuthority } from "./owner.js";
import { collaborativeMode, installation } from "./schema.js";
import { prepareStorage } from "./storage.js";

const maxDatabase = 1024 ** 3;
export const maxBackupBytes = maxDatabase + 128 * 1024;
const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

export function backupFailure(code = "BACKUP_FAILED") {
  return new OperationError(
    code,
    code === "BACKUP_BUSY"
      ? "Backup capture is busy. Retry explicitly after it finishes; no tool was invoked."
      : "Backup export did not complete. Check private storage and use stopped export for a large or busy installation.",
  );
}

export function backupSecretBytes(input: string) {
  const bytes = Buffer.from(input, "utf8");
  if (
    bytes.length < 16 ||
    bytes.length > 1024 ||
    /[\0\r\n]/u.test(input) ||
    bytes.toString("utf8") !== input
  ) {
    bytes.fill(0);
    throw new OperationError(
      "INPUT_INVALID",
      "Supply a backup secret of 16–1024 UTF-8 bytes without NUL or line breaks. Keep it separately; it cannot be recovered or reset.",
    );
  }
  return bytes;
}

export function backupOrigin(value: string | undefined | null) {
  const url = value && URL.canParse(value) ? new URL(value) : null;
  if (
    !url ||
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new OperationError(
      "BACKUP_ORIGIN_REQUIRED",
      "The stopped installation has no saved canonical origin. Supply its exact --origin URL for recovery metadata; this does not change hosting configuration.",
    );
  }
  return url.origin;
}

export async function deriveKey(
  secret: Buffer,
  salt: Buffer,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const child = fork(
    fileURLToPath(new URL("./backup-kdf.js", import.meta.url)),
    [],
    {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      serialization: "advanced",
    },
  );
  const closed = once(child, "close");
  const abort = () => {
    child.kill("SIGKILL");
  };
  signal.addEventListener("abort", abort, { once: true });
  let result: Buffer | undefined;
  child.on("message", (value: unknown) => {
    if (Buffer.isBuffer(value) && value.length === 32) {
      result = value;
    } else {
      child.kill("SIGKILL");
    }
  });
  try {
    child.send({ secret, salt });
    if (signal.aborted) {
      abort();
    }
    await closed;
    signal.throwIfAborted();
    if (!result) {
      throw backupFailure();
    }
    return result;
  } catch (error) {
    child.kill("SIGKILL");
    await closed.catch(() => {});
    result?.fill(0);
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function fileDigest(path: string, signal: AbortSignal) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, {
    highWaterMark: 64 * 1024,
    signal,
  })) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

export function createBackupService(
  database: Database.Database,
  dataDir: string,
  options: {
    pause?: (signal: AbortSignal) => Promise<() => Promise<void>>;
    owner?: ReturnType<typeof createOwnerService>;
  } = {},
) {
  let active: { controller: AbortController; done: Promise<void> } | undefined;
  let lastOnlineStart = -Infinity;
  let stopping = false;
  const service = {
    async online(
      authorization: { authority: OwnerAuthority; credential: unknown },
      input: unknown,
      peer: string,
      origin: string,
      signal: AbortSignal,
    ) {
      if (!authorization.credential || !options.owner) {
        throw new OperationError(
          "UNAUTHORIZED",
          "Online backup requires a Management Credential and current Owner password on this request.",
        );
      }
      authorization.authority.assert();
      const parsed = backupExportSchema.safeParse(input);
      if (!parsed.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Supply only backupSecret and the current Owner password in protected JSON input.",
        );
      }
      const secret = backupSecretBytes(parsed.data.backupSecret);
      try {
        const proof = await options.owner.verifyCurrentPassword(
          parsed.data.password,
          peer,
          authorization.authority,
        );
        return await service.export({
          secret,
          origin,
          signal,
          online: true,
          assert() {
            authorization.authority.assert();
            proof.assert();
          },
        });
      } finally {
        secret.fill(0);
      }
    },
    status() {
      return {
        available: !stopping,
        busy: active !== undefined,
        formatVersion: 1,
        producerVersion: "0.1.0",
      };
    },
    async cancel() {
      const job = active;
      job?.controller.abort(backupFailure("BACKUP_CANCELLED"));
      await job?.done;
    },
    stop() {
      stopping = true;
      active?.controller.abort(backupFailure("BACKUP_CANCELLED"));
    },
    async export(input: {
      secret: Buffer;
      origin: string;
      signal: AbortSignal;
      online?: boolean;
      assert?: () => void;
    }) {
      if (stopping || active) {
        throw backupFailure("BACKUP_BUSY");
      }
      if (input.online && performance.now() - lastOnlineStart < 60_000) {
        throw new OperationError(
          "BACKUP_RATE_LIMITED",
          "Online backup starts are limited to one per minute. Retry explicitly later, or stop the server for local export.",
        );
      }
      input.assert?.();
      if (input.online) {
        lastOnlineStart = performance.now();
      }
      const controller = new AbortController();
      const signal = AbortSignal.any([input.signal, controller.signal]);
      const timer = setTimeout(
        () => controller.abort(backupFailure("BACKUP_TIMEOUT")),
        180_000,
      );
      const deadline = performance.now() + 180_000;
      const authorityCheck = setInterval(() => {
        try {
          input.assert?.();
        } catch {
          controller.abort(backupFailure("BACKUP_CANCELLED"));
        }
      }, 50);
      let finish = () => {};
      const done = new Promise<void>((resolve) => {
        finish = resolve;
      });
      active = { controller, done };
      let stage: string | undefined;
      let key: Buffer | undefined;
      let snapshotKey: Buffer | undefined;
      let disposed = false;
      const dispose = async () => {
        if (disposed) {
          return;
        }
        disposed = true;
        clearTimeout(timer);
        clearInterval(authorityCheck);
        key?.fill(0);
        snapshotKey?.fill(0);
        try {
          if (stage) {
            await rm(stage, { recursive: true, force: true });
          }
        } catch {
          throw new OperationError(
            "BACKUP_CLEANUP_REQUIRED",
            "Private plaintext backup staging could not be removed. Inspect the private installation directory and remove only this failed export staging before retrying. A delivered encrypted artifact may already be complete.",
          );
        } finally {
          active = undefined;
          finish();
        }
      };
      try {
        signal.throwIfAborted();
        const salt = randomBytes(16);
        const nonce = randomBytes(12);
        key = await deriveKey(input.secret, salt, signal);
        input.secret.fill(0);
        stage = await mkdtemp(join(dataDir, ".backup-"));
        const path = join(stage, "snapshot.sqlite");
        const destination = await open(path, "wx", 0o600);
        await destination.close();
        const resume = options.pause
          ? await options.pause(signal)
          : async () => {};
        let captured: {
          installationId: string;
          createdAt: string;
          exportTime: string;
          publication: Buffer;
          installationKey: Buffer;
          migrations: ReturnType<typeof verifyMigrationHistory>;
        };
        try {
          const captureDeadline = input.online
            ? performance.now() + 10_000
            : deadline;
          const check = () => {
            signal.throwIfAborted();
            if (performance.now() >= captureDeadline) {
              throw backupFailure("BACKUP_TIMEOUT");
            }
          };
          check();
          prepareStorage(dataDir);
          const keyPath = join(dataDir, "installation.key");
          const publicationPath = join(dataDir, "installation-state.json");
          const keyInfo = await stat(keyPath);
          if (keyInfo.size !== 32) {
            throw incompleteState();
          }
          const publicationInfo = await stat(publicationPath);
          if (publicationInfo.size > 4096) {
            throw incompleteState();
          }
          const pageSize = Number(
            database.pragma("page_size", { simple: true }),
          );
          const pageCount = Number(
            database.pragma("page_count", { simple: true }),
          );
          if (pageCount * pageSize > maxDatabase) {
            throw backupFailure("BACKUP_TOO_LARGE");
          }
          const exportTime = new Date().toISOString();
          await database.backup(path, {
            progress({ totalPages }) {
              check();
              if (totalPages * pageSize > maxDatabase) {
                throw backupFailure("BACKUP_TOO_LARGE");
              }
              return 100;
            },
          });
          check();
          const pathInfo = await stat(path);
          if (pathInfo.size > maxDatabase) {
            throw backupFailure("BACKUP_TOO_LARGE");
          }
          const installationKey = await readFile(keyPath);
          snapshotKey = installationKey;
          const publication = await readFile(publicationPath);
          if (installationKey.length !== 32 || publication.length > 4096) {
            throw incompleteState();
          }
          const snapshot = new Database(path, {
            readonly: true,
            fileMustExist: true,
          });
          try {
            const db = drizzle(snapshot);
            const migrations = verifyMigrationHistory(db, migrationsFolder);
            const saved = db
              .select({
                installationId: installation.installationId,
                createdAt: installation.createdAt,
                keyVerifier: installation.keyVerifier,
              })
              .from(installation)
              .get();
            if (!saved) {
              throw incompleteState();
            }
            verifyInstallationKey(
              installationKey,
              saved.installationId,
              saved.keyVerifier,
            );
            const marker = await readPublication(dataDir, installationKey);
            if (marker?.phase !== "published") {
              throw incompleteState();
            }
            verifyPublicationIdentity(marker, saved);
            captured = {
              installationId: saved.installationId,
              createdAt: saved.createdAt,
              exportTime,
              publication,
              installationKey,
              migrations,
            };
          } finally {
            snapshot.close();
          }
          check();
        } finally {
          await resume();
        }
        signal.throwIfAborted();
        const snapshotInfo = await stat(path);
        const databaseDigest = await fileDigest(path, signal);
        const components = {
          key: {
            length: 32,
            sha256: createHash("sha256")
              .update(captured.installationKey)
              .digest("hex"),
          },
          publication: {
            length: captured.publication.length,
            sha256: createHash("sha256")
              .update(captured.publication)
              .digest("hex"),
          },
          database: {
            length: snapshotInfo.size,
            sha256: databaseDigest,
          },
        };
        const manifest = Buffer.from(
          JSON.stringify({
            version: 1,
            producerVersion: "0.1.0",
            migrations: captured.migrations,
            installationId: captured.installationId,
            createdAt: captured.createdAt,
            exportTime: captured.exportTime,
            canonicalOrigin: backupOrigin(input.origin),
            restorePolicy: "reauthorize-v1",
            components,
          }),
        );
        if (manifest.length > 65536) {
          throw backupFailure("BACKUP_TOO_LARGE");
        }
        const length =
          4 +
          manifest.length +
          32 +
          captured.publication.length +
          components.database.length;
        const header = Buffer.alloc(48);
        header.write("PBYBKUP\0", 0, "ascii");
        header.writeUInt16BE(1, 8);
        header.writeUInt16BE(1, 10);
        salt.copy(header, 12);
        nonce.copy(header, 28);
        header.writeBigUInt64BE(BigInt(length), 40);
        const manifestLength = Buffer.alloc(4);
        manifestLength.writeUInt32BE(manifest.length);
        const cipher = createCipheriv("aes-256-gcm", key, nonce, {
          authTagLength: 16,
        });
        cipher.setAAD(header);
        const receipt = {
          exportId: randomUUID(),
          completed: true,
          snapshotTime: captured.exportTime,
          formatVersion: 1,
          producerVersion: "0.1.0",
          byteCount: length + 64,
        };
        const assert = () => {
          signal.throwIfAborted();
          input.assert?.();
        };
        return {
          receipt,
          signal,
          dispose,
          async *bytes() {
            try {
              assert();
              yield header;
              for (const bytes of [
                manifestLength,
                manifest,
                captured.installationKey,
                captured.publication,
              ]) {
                assert();
                yield cipher.update(bytes);
              }
              for await (const chunk of createReadStream(path, {
                highWaterMark: 64 * 1024,
                signal,
              })) {
                assert();
                yield cipher.update(chunk);
              }
              assert();
              yield cipher.final();
              yield cipher.getAuthTag();
            } finally {
              captured.installationKey.fill(0);
            }
          },
        };
      } catch (error) {
        input.secret.fill(0);
        await dispose();
        throw error instanceof OperationError ? error : backupFailure();
      }
    },
  };
  return service;
}

export async function exportStoppedInstallation(
  directory: string,
  secret: Buffer,
  signal: AbortSignal,
  origin?: string,
) {
  if (
    !existsSync(join(directory, "patchbay.sqlite")) ||
    !existsSync(join(directory, "installation.key")) ||
    !existsSync(join(directory, "installation-state.json"))
  ) {
    throw incompleteState();
  }
  const dataDir = prepareStorage(directory);
  const release = await acquireInstallationLock(dataDir);
  let database: Database.Database | undefined;
  try {
    database = new Database(join(dataDir, "patchbay.sqlite"), {
      readonly: true,
      fileMustExist: true,
    });
    const db = drizzle(database);
    verifyMigrationHistory(db, migrationsFolder);
    const hasMode = db.get(
      sql`SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'collaborative_mode'`,
    );
    if (hasMode && db.select().from(collaborativeMode).get()) {
      throw new OperationError(
        "INSTALLATION_MODE",
        "This backup command supports Owner installations.",
      );
    }
    const columns = z
      .array(z.object({ name: z.string() }).passthrough())
      .parse(database.pragma("table_info(installation)"));
    const savedOrigin = columns.some(
      (column) => column.name === "recovery_origin",
    )
      ? database
          .prepare(
            "SELECT recovery_origin FROM installation WHERE singleton = 1",
          )
          .pluck()
          .get()
      : null;
    const artifact = await createBackupService(database, dataDir).export({
      secret,
      origin: backupOrigin(
        origin ?? (typeof savedOrigin === "string" ? savedOrigin : null),
      ),
      signal,
    });
    const dispose = artifact.dispose;
    return {
      ...artifact,
      async dispose() {
        try {
          await dispose();
        } finally {
          database?.close();
          release();
        }
      },
    };
  } catch (error) {
    database?.close();
    release();
    throw error;
  }
}
