import { closeSync, existsSync, openSync } from "node:fs";
import { join } from "node:path";
import { OperationError, tryCatch } from "@patchbay/utils";
import Database from "better-sqlite3";

export async function acquireInstallationLock(dataDir: string) {
  const path = join(dataDir, "installation-lock.sqlite");

  if (!existsSync(path)) {
    closeSync(openSync(path, "ax", 0o600));
  }

  const lock = new Database(path, { timeout: 0 });
  const [error] = await tryCatch(() => lock.exec("BEGIN EXCLUSIVE"));

  if (error) {
    lock.close();
    throw new OperationError(
      "INSTALLATION_BUSY",
      "This installation is already in use. Stop its server before offline changes, or select another --data-dir.",
    );
  }

  return () => {
    lock.close();
  };
}
