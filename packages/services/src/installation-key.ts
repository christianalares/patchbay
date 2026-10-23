import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OperationError } from "@patchbay/utils";
import {
  initializingKeyName,
  publishInitializedFile,
} from "./initialization.js";

export function readInstallationKey(dataDir: string) {
  const path = join(dataDir, "installation.key");

  if (!existsSync(path)) {
    if (existsSync(join(dataDir, "patchbay.sqlite"))) {
      throw unavailableKey();
    }

    const stagedPath = join(dataDir, initializingKeyName);
    rmSync(stagedPath, { force: true });
    writeFileSync(stagedPath, randomBytes(32), {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
    publishInitializedFile(stagedPath, path);
  }

  const key = readFileSync(path);

  if (key.length !== 32) {
    throw unavailableKey();
  }

  return key;
}

export function unavailableKey() {
  return new OperationError(
    "KEY_UNAVAILABLE",
    "The installation key is missing or invalid. Restore the matching key or a complete backup; no replacement key was generated.",
  );
}

export function keyVerifier(key: Buffer, installationId: string) {
  return createHmac("sha256", key)
    .update(`patchbay.installation.v1\0${installationId}`)
    .digest("hex");
}

export function verifyInstallationKey(
  key: Buffer,
  installationId: string,
  saved: string | null,
) {
  const expected = Buffer.from(keyVerifier(key, installationId), "hex");
  const actual = Buffer.from(saved ?? "", "hex");

  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw unavailableKey();
  }
}
