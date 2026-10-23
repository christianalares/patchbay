import { closeSync, fsyncSync, openSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

export const initializingDatabaseName = "installation-initializing.sqlite";
export const initializingKeyName = "installation-key-initializing";

export function discardUnpublishedDatabase(dataDir: string) {
  const path = join(dataDir, initializingDatabaseName);

  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    rmSync(`${path}${suffix}`, { force: true });
  }

  return path;
}

export function publishInitializedFile(stagedPath: string, finalPath: string) {
  syncFile(stagedPath);
  renameSync(stagedPath, finalPath);
  syncFile(dirname(finalPath));
}

function syncFile(path: string) {
  const descriptor = openSync(path, "r");

  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}
