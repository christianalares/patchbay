import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, realpath, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { OperationError, tryCatch } from "@patchbay/utils";
import { z } from "zod";

const clientSchema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().optional(),
  issuer: z.string(),
});
const tokensSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.literal("Bearer"),
  refresh_token: z.string().optional(),
  expires_in: z.number().positive().optional(),
  scope: z.string().optional(),
  issuer: z.string(),
});
export const consumerProfileSchema = z.object({
  resource: z.url(),
  issuer: z.url(),
  installationId: z.uuid(),
  development: z.boolean(),
  client: clientSchema.optional(),
  tokens: tokensSchema.optional(),
  expiresAt: z.number().optional(),
  redirect: z.url().optional(),
  verifier: z.string().optional(),
  discovery: z
    .object({
      authorizationServerUrl: z.string(),
      resourceMetadataUrl: z.string().optional(),
    })
    .optional(),
});
export type ConsumerProfile = z.infer<typeof consumerProfileSchema>;
export type ConsumerFlags = {
  profile?: string;
  "consumer-dir"?: string;
  resource?: string;
  "dev-consumer-oauth"?: boolean;
};

function unsafe() {
  return new OperationError(
    "CONSUMER_PROFILE_UNSAFE",
    "Consumer storage must be owned mode0700 directories and regular mode0600 files, without links. Check --consumer-dir.",
  );
}
export async function consumerStorage(flags: ConsumerFlags, create = false) {
  const name = flags.profile ?? "default";
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name)) {
    throw new OperationError(
      "PROFILE_INVALID",
      "Use a profile name of 1–64 letters, digits, underscores or hyphens.",
    );
  }
  const directory = resolve(
    flags["consumer-dir"] ?? join(homedir(), ".patchbay-consumers"),
  );
  if (create) {
    const [error] = await tryCatch(() => mkdir(directory, { mode: 0o700 }));
    if (error && !("code" in error && error.code === "EEXIST")) {
      throw unsafe();
    }
  }
  const [error, info] = await tryCatch(() => lstat(directory));
  if (
    error ||
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (info.mode & 0o777) !== 0o700 ||
    (process.getuid && info.uid !== process.getuid())
  ) {
    throw unsafe();
  }
  const canonical = await realpath(directory);
  if (canonical !== directory) {
    throw new OperationError(
      "CONSUMER_PROFILE_UNSAFE",
      "Consumer storage cannot traverse symlinks. Use the directory's canonical real path with --consumer-dir.",
    );
  }
  const path = join(directory, `${name}.json`);
  async function read(optional = false) {
    const [error, file] = await tryCatch(() =>
      open(path, constants.O_RDONLY | constants.O_NOFOLLOW),
    );
    if (error) {
      if (optional && "code" in error && error.code === "ENOENT") {
        return undefined;
      }
      throw new OperationError(
        "CONSUMER_PROFILE_UNAVAILABLE",
        "Use consumer login to authorize this profile, or check its private storage.",
      );
    }
    try {
      const info = await file.stat();
      if (
        !info.isFile() ||
        info.nlink !== 1 ||
        (info.mode & 0o777) !== 0o600 ||
        info.size > 65536 ||
        (process.getuid && info.uid !== process.getuid())
      ) {
        throw unsafe();
      }
      const text = await file.readFile("utf8");
      const [error, profile] = await tryCatch(() =>
        consumerProfileSchema.parse(JSON.parse(text)),
      );
      if (error) {
        throw new OperationError(
          "CONSUMER_PROFILE_INVALID",
          "This consumer profile is invalid. Use consumer logout, then consumer login to enroll again.",
        );
      }
      return profile;
    } finally {
      await file.close();
    }
  }
  async function syncDirectory() {
    const handle = await open(
      directory,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  return {
    name,
    directory,
    path,
    read,
    async write(profile: ConsumerProfile) {
      await read(true);
      const temporary = join(directory, `.${name}.${randomUUID()}.tmp`);
      const file = await open(temporary, "wx", 0o600);
      try {
        await file.writeFile(
          `${JSON.stringify(consumerProfileSchema.parse(profile))}\n`,
        );
        await file.sync();
      } finally {
        await file.close();
      }
      const [publishError] = await tryCatch(async () => {
        await rename(temporary, path);
        await syncDirectory();
      });
      const [cleanupError] = await tryCatch(() => unlink(temporary));
      if (publishError) {
        throw publishError;
      }
      if (
        cleanupError &&
        !("code" in cleanupError && cleanupError.code === "ENOENT")
      ) {
        throw cleanupError;
      }
    },
    async remove() {
      await unlink(path);
      await syncDirectory();
    },
    async lock() {
      const lockPath = join(directory, `.${name}.lock`);
      const deadline = performance.now() + 15000;
      for (;;) {
        const [error, file] = await tryCatch(() => open(lockPath, "wx", 0o600));
        if (!error) {
          await file.writeFile(String(process.pid));
          await file.sync();
          return async (retain = false) => {
            const [error] = await tryCatch(async () => {
              await file.close();
              if (!retain) {
                await unlink(lockPath);
              }
            });
            if (error) {
              process.stderr.write(
                "Consumer profile lock cleanup is unconfirmed. Restore private storage access, inspect the crashed-process .lock file, then use consumer logout/login.\n",
              );
              process.exitCode = 1;
            }
          };
        }
        if (
          !("code" in error && error.code === "EEXIST") ||
          performance.now() >= deadline
        ) {
          throw new OperationError(
            "CONSUMER_PROFILE_BUSY",
            "Another command owns this consumer profile. Wait for it to finish; after a crashed command, inspect and remove its private .lock file before consumer logout/login.",
          );
        }
        await delay(50);
      }
    },
  };
}
