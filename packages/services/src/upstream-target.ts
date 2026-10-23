import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { FetchLike } from "@modelcontextprotocol/client";
import type { ConnectionSettings } from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import ipaddr from "ipaddr.js";

export function targetDenied() {
  return new OperationError(
    "TARGET_DENIED",
    "Choose an approved HTTP(S) endpoint. Public access requires public addresses; internal access still denies metadata, link-local and special destinations. Credentials require HTTPS or explicit plaintext acceptance for this internal endpoint.",
  );
}
export function validateTarget(
  settings: Pick<
    ConnectionSettings,
    "endpoint" | "network" | "allowPlaintextCredentials"
  >,
  hasCredential: boolean,
) {
  const url = new URL(settings.endpoint);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    (hasCredential &&
      url.protocol !== "https:" &&
      (settings.network !== "internal" || !settings.allowPlaintextCredentials))
  ) {
    throw targetDenied();
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(hostname)) {
    const authority = settings.endpoint.match(/^https?:\/\/([^/]+)/)?.[1];
    // URL normalizes alternate IPv4 encodings before the address policy sees them.
    if (authority !== url.host) {
      throw targetDenied();
    }
    assertAddress(hostname, settings.network);
  }
  if (
    ["metadata.google.internal", "metadata", "instance-data"].includes(
      hostname.toLowerCase(),
    )
  ) {
    throw targetDenied();
  }
  return url;
}
function assertAddress(address: string, network: string) {
  const parsed = ipaddr.parse(address);
  const range = parsed.range();
  const allowed =
    range === "unicast" ||
    (network === "internal" &&
      ["private", "loopback", "uniqueLocal"].includes(range));
  // Azure's virtual platform address is globally classified but is metadata authority.
  if (
    !allowed ||
    parsed.toString() === "168.63.129.16" ||
    parsed.toNormalizedString() ===
      ipaddr.parse("fd00:ec2::254").toNormalizedString()
  ) {
    throw targetDenied();
  }
}
export function assertJsonDepth(text: string) {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (const char of text) {
    if (quoted) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        quoted = false;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === "{" || char === "[") {
      depth += 1;
      if (depth > 32) {
        throw new OperationError(
          "UPSTREAM_INVALID_RESULT",
          "The upstream response exceeds the supported nesting depth.",
        );
      }
    } else if (char === "}" || char === "]") {
      depth -= 1;
    }
  }
}

export function createTargetFetch(
  settings: ConnectionSettings,
  signal: AbortSignal,
  assertCurrent: () => void,
): FetchLike {
  const target = validateTarget(settings, settings.credential.type !== "none");
  let bytes = 0;
  return async (input, init) => {
    if (
      String(input) !== target.href ||
      !["POST", "GET", "DELETE"].includes(init?.method ?? "GET")
    ) {
      throw targetDenied();
    }
    signal.throwIfAborted();
    const hostname = target.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(hostname)
      ? [{ address: hostname, family: isIP(hostname) }]
      : await Promise.race([
          lookup(hostname, { all: true }),
          new Promise<never>((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), {
              once: true,
            });
          }),
        ]);
    signal.throwIfAborted();
    for (const address of addresses) {
      assertAddress(address.address, settings.network);
    }
    const pinned = addresses[0];
    if (!pinned) {
      throw targetDenied();
    }
    const headers = Object.fromEntries(new Headers(init?.headers));
    headers["accept-encoding"] = "gzip, deflate, br";
    const [error, response] = await tryCatch(
      () =>
        new Promise<Response>((resolve, reject) => {
          // No await separates durable authority/revision verification and network handoff.
          assertCurrent();
          const outgoing = (
            target.protocol === "https:" ? httpsRequest : httpRequest
          )(
            target,
            {
              method: init?.method ?? "GET",
              headers,
              signal,
              agent: false,
              maxHeaderSize: 16_384,
              lookup: (_name, _options, callback) => callback(null, [pinned]),
            },
            (incoming) => {
              const status = incoming.statusCode ?? 500;
              if (status >= 300 && status < 400) {
                incoming.destroy();
                reject(
                  new OperationError(
                    "UPSTREAM_REDIRECT",
                    "The endpoint redirects. Save the final approved endpoint explicitly; redirects are never followed.",
                  ),
                );
                return;
              }
              if (status === 401 || status === 403) {
                incoming.destroy();
                reject(
                  new OperationError(
                    "CONNECTION_REAUTH_REQUIRED",
                    "The upstream rejected this Connection's credentials. Replace the saved credential and probe again.",
                  ),
                );
                return;
              }
              if (status === 429 || status >= 400) {
                incoming.destroy();
                reject(
                  new OperationError(
                    status === 429
                      ? "UPSTREAM_RATE_LIMITED"
                      : "UPSTREAM_UNAVAILABLE",
                    "The upstream could not complete discovery. Check its availability and retry explicitly.",
                  ),
                );
                return;
              }
              const encoding = incoming.headers["content-encoding"];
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
                reject(
                  new OperationError(
                    "UPSTREAM_INVALID_RESULT",
                    "The upstream uses an unsupported encoding.",
                  ),
                );
                return;
              }
              const stream = decompressor
                ? incoming.pipe(decompressor)
                : incoming;
              const chunks: Buffer[] = [];
              stream.on("data", (chunk: Buffer) => {
                bytes += chunk.length;
                if (bytes > 4 * 1024 * 1024) {
                  incoming.destroy();
                  stream.destroy();
                  reject(
                    new OperationError(
                      "UPSTREAM_TOO_LARGE",
                      "Discovery exceeds the cumulative 4 MiB limit. Reduce the upstream tool inventory.",
                    ),
                  );
                } else {
                  chunks.push(chunk);
                }
              });
              incoming.on("error", reject);
              stream.on("error", reject);
              stream.on("end", () => {
                const body = Buffer.concat(chunks).toString("utf8");
                const [depthError] = syncDepth(
                  body,
                  incoming.headers["content-type"],
                );
                if (depthError) {
                  reject(depthError);
                  return;
                }
                const responseHeaders = new Headers();
                for (const name of [
                  "content-type",
                  "mcp-session-id",
                  "mcp-protocol-version",
                ]) {
                  const value = incoming.headers[name];
                  if (typeof value === "string") {
                    responseHeaders.set(name, value);
                  }
                }
                resolve(
                  new Response(status === 204 || status === 202 ? null : body, {
                    status,
                    headers: responseHeaders,
                  }),
                );
              });
            },
          );
          outgoing.on("error", reject);
          if (typeof init?.body === "string") {
            outgoing.end(init.body);
          } else {
            outgoing.end();
          }
        }),
    );
    if (error) {
      throw error;
    }
    return response;
  };
}
function syncDepth(
  body: string,
  contentType: string | undefined,
): [Error | null] {
  try {
    if (contentType?.includes("text/event-stream")) {
      let eventData: string[] = [];
      for (const line of body.split(/\r\n|\r|\n/)) {
        if (line === "") {
          assertJsonDepth(eventData.join("\n"));
          eventData = [];
        } else if (line.startsWith("data:")) {
          eventData.push(line.slice(5).replace(/^ /, ""));
        }
      }
      assertJsonDepth(eventData.join("\n"));
    } else {
      assertJsonDepth(body);
    }
    return [null];
  } catch (error) {
    return [error instanceof Error ? error : new Error("Invalid response")];
  }
}
