import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { OperationError, tryCatch } from "@patchbay/utils";

export async function readJsonDocument(
  path: string,
  profile: "openapi" | "catalog",
) {
  const [error, document] = await tryCatch(async () => {
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      const limit = (profile === "catalog" ? 8 : 4) * 1024 * 1024;
      if (!stat.isFile() || stat.size > limit) {
        throw new Error("Invalid document file");
      }
      const bytes = Buffer.alloc(limit + 1);
      let size = 0;
      while (size <= limit) {
        const read = await file.read(bytes, size, bytes.length - size, null);
        if (read.bytesRead === 0) {
          break;
        }
        size += read.bytesRead;
      }
      if (size > limit) {
        throw new Error("Oversized document");
      }
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        bytes.subarray(0, size),
      );
    } finally {
      await file.close();
    }
  });
  if (error) {
    throw new OperationError(
      profile === "catalog" ? "CATALOG_INCOMPATIBLE" : "OPENAPI_INVALID",
      `Choose a regular UTF-8 JSON document file of at most ${profile === "catalog" ? 8 : 4} MiB using --document PATH.`,
    );
  }
  return document;
}
