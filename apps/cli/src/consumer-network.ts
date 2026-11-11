import type { OAuthDiscoveryState } from "@modelcontextprotocol/client";
import { installationStatusSchema } from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import type { ConsumerProfile } from "./consumer-profile.js";

export function consumerTarget(resource: string, development: boolean) {
  const url = URL.canParse(resource) ? new URL(resource) : undefined;
  if (
    !url ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/mcp\/[0-9a-f-]{36}$/.test(url.pathname) ||
    url.href !== resource ||
    !["https:", "http:"].includes(url.protocol)
  ) {
    throw new OperationError(
      "CONSUMER_TARGET_INVALID",
      "Use the exact public /mcp/GROUP_ID URL, without credentials, query or fragment.",
    );
  }
  if (
    url.protocol !== "https:" &&
    !(development && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  ) {
    throw new OperationError(
      "CONSUMER_HTTPS_REQUIRED",
      "Consumer OAuth requires HTTPS. Only explicit --dev-consumer-oauth permits loopback HTTP development.",
    );
  }
  return {
    origin: url.origin,
    resource: url.href,
    issuer: `${url.origin}/oauth`,
    metadata: `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`,
  };
}
export function consumerFetch(target: ReturnType<typeof consumerTarget>) {
  const allowed = new Set([
    target.resource,
    target.metadata,
    `${target.origin}/api/installation/status`,
    `${target.origin}/.well-known/oauth-authorization-server/oauth`,
    ...["register", "token", "revoke"].map(
      (route) => `${target.issuer}/${route}`,
    ),
  ]);
  return async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!allowed.has(url)) {
      throw new OperationError(
        "CONSUMER_TARGET_MISMATCH",
        "Discovery or endpoint differs from this profile's exact installation/resource. No credential was sent there. Check the target and enroll a separate profile.",
      );
    }
    const response = await fetch(input, {
      ...init,
      redirect: "error",
      signal:
        init?.signal ??
        AbortSignal.timeout(url === target.resource ? 65000 : 15000),
    });
    const limit = url === target.resource ? 4 * 1024 * 1024 : 65536;
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) {
            break;
          }
          size += chunk.value.byteLength;
          if (size > limit) {
            await reader.cancel();
            throw new OperationError(
              "CONSUMER_RESPONSE_TOO_LARGE",
              "The target response exceeded the consumer limit. Check the server; no request was retried.",
            );
          }
          chunks.push(chunk.value);
        }
      } finally {
        reader.releaseLock();
      }
    }
    const bytes = Buffer.concat(chunks);
    if (url === `${target.issuer}/token`) {
      const [error, tokenResponse] = await tryCatch((): unknown => {
        return JSON.parse(bytes.toString("utf8"));
      });
      if (
        error ||
        !response.ok ||
        typeof tokenResponse !== "object" ||
        tokenResponse === null ||
        "error" in tokenResponse ||
        !("token_type" in tokenResponse) ||
        tokenResponse.token_type !== "Bearer" ||
        ("scope" in tokenResponse &&
          (typeof tokenResponse.scope !== "string" ||
            tokenResponse.scope
              .split(" ")
              .some((scope) => !["mcp", "offline_access"].includes(scope))))
      ) {
        throw new OperationError(
          "CONSUMER_REENROLL_REQUIRED",
          "Token exchange failed or returned an invalid response. Do not replay the code or refresh token. Use consumer logout, then consumer login for a fresh browser enrollment.",
        );
      }
    }
    return new Response(
      response.status === 204 || response.status === 304 ? null : bytes,
      {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      },
    );
  };
}
export function validateDiscovery(
  target: ReturnType<typeof consumerTarget>,
  state: OAuthDiscoveryState,
) {
  const metadata = state.authorizationServerMetadata;
  if (
    state.authorizationServerUrl !== target.issuer ||
    state.resourceMetadata?.resource !== target.resource ||
    state.resourceMetadata.authorization_servers?.length !== 1 ||
    state.resourceMetadata.authorization_servers[0] !== target.issuer ||
    !metadata ||
    metadata.issuer !== target.issuer ||
    metadata.authorization_endpoint !== `${target.issuer}/authorize` ||
    metadata.token_endpoint !== `${target.issuer}/token` ||
    metadata.registration_endpoint !== `${target.issuer}/register` ||
    !("revocation_endpoint" in metadata) ||
    metadata.revocation_endpoint !== `${target.issuer}/revoke`
  ) {
    throw new OperationError(
      "CONSUMER_TARGET_MISMATCH",
      "OAuth metadata does not match this exact Patchbay issuer/resource and endpoints. Check the installation before enrolling again.",
    );
  }
  return metadata;
}
export async function consumerStatus(
  target: ReturnType<typeof consumerTarget>,
  expected?: ConsumerProfile,
) {
  const response = await consumerFetch(target)(
    `${target.origin}/api/installation/status`,
  );
  if (!response.ok) {
    throw new OperationError(
      "CONSUMER_TARGET_UNAVAILABLE",
      "Cannot verify the installation with normal TLS verification. Check the URL, certificate and network; no credential was sent.",
    );
  }
  const body: unknown = await response.json();
  const status = installationStatusSchema.parse(body);
  if (
    expected &&
    (expected.installationId !== status.installationId ||
      expected.issuer !== target.issuer)
  ) {
    throw new OperationError(
      "INSTALLATION_CHANGED",
      "This target now serves a different installation or issuer. No credential was sent. Check the target, then consumer logout/login to enroll again.",
    );
  }
  return status;
}
