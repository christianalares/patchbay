import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { FetchLike } from "@modelcontextprotocol/client";
import type { ConnectionSettings } from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import ipaddr from "ipaddr.js";
import {
  type DiscoveryBudget,
  readUpstreamResponse,
} from "./upstream-response.js";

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

export function assertAddress(address: string, network: string) {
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
    ["fd00:ec2::254", "fd20:ce::254"].some((metadata) => {
      return (
        parsed.toNormalizedString() ===
        ipaddr.parse(metadata).toNormalizedString()
      );
    })
  ) {
    throw targetDenied();
  }
}

export function createTargetFetch(
  settings: ConnectionSettings,
  signal: AbortSignal,
  assertCurrent: () => void,
  handoff?: (
    start: () => Promise<Response>,
    init?: RequestInit,
  ) => Promise<Response>,
  operation?: { url: URL; responseProfile: "openapi" | "oauth" | "metadata" },
  discoveryBudget?: DiscoveryBudget,
): FetchLike {
  const base = validateTarget(settings, settings.credential.type !== "none");
  const target = operation?.url ?? base;
  if (
    operation &&
    (target.origin !== base.origin ||
      (operation.responseProfile === "openapi"
        ? !target.pathname.startsWith(`${base.pathname.replace(/\/$/, "")}/`)
        : target.href !== base.href) ||
      target.username ||
      target.password ||
      target.hash)
  ) {
    throw targetDenied();
  }
  const budget: DiscoveryBudget = discoveryBudget ?? {
    wireBytes: 0,
    decodedBytes: 0,
  };
  return async (input, init) => {
    if (
      String(input) !== target.href ||
      !(
        operation
          ? ["GET", "POST", "PUT", "PATCH", "DELETE"]
          : ["POST", "GET", "DELETE"]
      ).includes(init?.method ?? "GET")
    ) {
      throw targetDenied();
    }

    const requestSignal = init?.signal
      ? AbortSignal.any([signal, init.signal])
      : signal;
    requestSignal.throwIfAborted();
    const hostname = target.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(hostname)
      ? [
          {
            address: hostname,
            family: isIP(hostname),
          },
        ]
      : await resolveAddresses(hostname, requestSignal);
    requestSignal.throwIfAborted();
    for (const address of addresses) {
      assertAddress(address.address, settings.network);
    }

    const pinned = addresses[0];
    if (!pinned) {
      throw targetDenied();
    }

    const headers = Object.fromEntries(new Headers(init?.headers));
    headers["accept-encoding"] = "gzip, deflate, br";
    const start = () => {
      return new Promise<Response>((resolve, reject) => {
        // No await separates durable authority/revision verification and network handoff.
        assertCurrent();
        const outgoing = (
          target.protocol === "https:" ? httpsRequest : httpRequest
        )(
          target,
          {
            method: init?.method ?? "GET",
            headers,
            signal: requestSignal,
            agent: false,
            maxHeaderSize: 16_384,
            lookup: (_name, _options, callback) => {
              return callback(null, [pinned]);
            },
          },
          (incoming) => {
            readUpstreamResponse(
              incoming,
              budget,
              operation?.responseProfile,
            ).then(resolve, reject);
          },
        );
        outgoing.on("error", reject);
        if (
          typeof init?.body === "string" ||
          init?.body instanceof URLSearchParams
        ) {
          outgoing.end(String(init.body));
        } else {
          outgoing.end();
        }
      });
    };
    return handoff ? handoff(start, init) : start();
  };
}

export async function resolveAddresses(hostname: string, signal: AbortSignal) {
  let abort = () => {};
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => {
      return reject(signal.reason);
    };
    signal.addEventListener("abort", abort, {
      once: true,
    });
  });
  try {
    const addresses = await Promise.race([
      lookup(hostname, {
        all: true,
      }),
      cancelled,
    ]);
    return addresses;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export async function assertTargetResolvable(
  settings: ConnectionSettings,
  signal: AbortSignal,
) {
  const target = validateTarget(settings, settings.credential.type !== "none");
  const hostname = target.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(hostname)
    ? [{ address: hostname }]
    : await resolveAddresses(hostname, signal);
  signal.throwIfAborted();
  if (addresses.length === 0) {
    throw targetDenied();
  }
  for (const address of addresses) {
    assertAddress(address.address, settings.network);
  }
}
