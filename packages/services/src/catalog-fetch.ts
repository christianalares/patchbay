import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { OperationError } from "@patchbay/utils";
import {
  assertAddress,
  resolveAddresses,
  validateTarget,
} from "./upstream-target.js";

export function validateCatalogUrl(
  endpoint: string,
  development: boolean,
  allowedDevelopment: boolean,
) {
  const url = validateTarget(
    {
      endpoint,
      network: development ? "internal" : "public",
      allowPlaintextCredentials: false,
    },
    false,
  );
  if (
    development
      ? !allowedDevelopment || !["127.0.0.1", "[::1]"].includes(url.hostname)
      : url.protocol !== "https:"
  ) {
    throw new OperationError(
      "CATALOG_UNTRUSTED",
      "Use an exact HTTPS public catalog URL, or explicitly enabled literal-loopback catalog development mode.",
    );
  }
  return url;
}
export async function fetchCatalog(
  endpoint: string,
  development: boolean,
  allowedDevelopment: boolean,
  signal: AbortSignal,
) {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
  const url = validateCatalogUrl(endpoint, development, allowedDevelopment);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(hostname)
    ? [{ address: hostname, family: isIP(hostname) }]
    : await resolveAddresses(hostname, requestSignal);
  requestSignal.throwIfAborted();
  for (const address of addresses) {
    assertAddress(address.address, development ? "internal" : "public");
  }
  const pinned = addresses[0];
  if (!pinned) {
    throw new Error("No approved catalog address");
  }
  return new Promise<string | null>((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "Accept-Encoding": "gzip, deflate, br",
        },
        signal: requestSignal,
        agent: false,
        maxHeaderSize: 16_384,
        lookup: (_name, _options, callback) => callback(null, [pinned]),
      },
      (incoming) => {
        readCatalog(incoming).then(resolve, reject);
      },
    );
    request.on("error", reject);
    request.end();
  });
}
async function readCatalog(incoming: IncomingMessage) {
  if (incoming.statusCode === 304) {
    incoming.resume();
    return null;
  }
  if (incoming.statusCode !== 200) {
    incoming.destroy();
    throw new Error("Catalog unavailable or redirected");
  }
  const encoding = incoming.headers["content-encoding"]?.toLowerCase();
  const decompressor =
    encoding === "gzip"
      ? createGunzip()
      : encoding === "deflate"
        ? createInflate()
        : encoding === "br"
          ? createBrotliDecompress()
          : null;
  if (encoding && !decompressor && encoding !== "identity") {
    incoming.destroy();
    throw new Error("Unsupported encoding");
  }
  const limit = 16 * 1024 * 1024;
  let wire = 0;
  incoming.on("data", (chunk: Buffer) => {
    wire += chunk.length;
    if (wire > limit) {
      incoming.destroy(new Error("Catalog envelope bound"));
    }
  });
  const stream = decompressor ? incoming.pipe(decompressor) : incoming;
  incoming.on("error", (error) => {
    decompressor?.destroy(error);
  });
  let decoded = 0;
  const chunks: Buffer[] = [];
  try {
    for await (const data of stream) {
      const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data);
      decoded += chunk.length;
      if (decoded > limit) {
        throw new Error("Catalog decompressed bound");
      }
      chunks.push(chunk);
    }
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      Buffer.concat(chunks),
    );
  } finally {
    incoming.destroy();
    decompressor?.destroy();
  }
}
