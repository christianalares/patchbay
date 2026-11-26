import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { OperationError } from "@patchbay/utils";
import {
  initializingDatabaseName,
  initializingKeyName,
} from "./initialization.js";
import {
  publicationName,
  stagedPublicationName,
} from "./installation-publication.js";

export function prepareStorage(dataDir: string, { create = true } = {}) {
  if (create) {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  }
  const directory = lstatSync(dataDir);

  if (
    !directory.isDirectory() ||
    directory.uid !== process.getuid?.() ||
    (directory.mode & 0o077) !== 0
  ) {
    throw unsafeStorage();
  }

  const canonicalPath = realpathSync(dataDir);

  for (const name of [
    "patchbay.sqlite",
    "patchbay.sqlite-wal",
    "patchbay.sqlite-shm",
    "patchbay.sqlite-journal",
    "installation.key",
    publicationName,
    stagedPublicationName,
    "installation-lock.sqlite",
    "installation-lock.sqlite-journal",
    initializingKeyName,
    initializingDatabaseName,
    `${initializingDatabaseName}-wal`,
    `${initializingDatabaseName}-shm`,
    `${initializingDatabaseName}-journal`,
  ]) {
    const file = lstatSync(join(canonicalPath, name), {
      throwIfNoEntry: false,
    });

    if (
      file &&
      (!file.isFile() ||
        file.nlink !== 1 ||
        file.uid !== directory.uid ||
        (file.mode & 0o077) !== 0)
    ) {
      throw unsafeStorage();
    }
  }

  return canonicalPath;
}

function unsafeStorage() {
  return new OperationError(
    "STORAGE_UNSAFE",
    "Use a private data directory owned by the service account (0700), with regular unlinked files (0600). Remove symlinks and correct ownership/permissions before retrying.",
  );
}
