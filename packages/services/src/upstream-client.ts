import {
  Client,
  type FetchLike,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { ConnectionSettings } from "@patchbay/contracts";

export function createUpstreamClient(
  settings: ConnectionSettings,
  secret: string | null,
  fetch: FetchLike,
) {
  const client = new Client(
    { name: "Patchbay", version: "0.1.0" },
    {
      capabilities: {},
      inputRequired: { autoFulfill: false },
      enforceStrictCapabilities: true,
      versionNegotiation:
        settings.protocolVersion === "2026-07-28"
          ? { mode: { pin: "2026-07-28" }, probe: { maxRetries: 0 } }
          : { mode: "legacy" },
      supportedProtocolVersions: [settings.protocolVersion],
      jsonSchemaValidator: {
        getValidator() {
          throw new Error("Tool schemas require bounded worker validation");
        },
      },
    },
  );
  const headers = new Headers();
  if (
    secret &&
    (settings.credential.type === "bearer" ||
      settings.credential.type === "oauth")
  ) {
    headers.set("Authorization", `Bearer ${secret}`);
  }
  if (secret && settings.credential.type === "header") {
    headers.set(settings.credential.headerName, secret);
  }
  const transport = new StreamableHTTPClientTransport(
    new URL(settings.endpoint),
    {
      requestInit: { headers, redirect: "error" },
      fetch,
      onInsufficientScope: "throw",
      maxStepUpRetries: 0,
      reconnectionOptions: {
        maxRetries: 0,
        initialReconnectionDelay: 100,
        maxReconnectionDelay: 100,
        reconnectionDelayGrowFactor: 1,
      },
    },
  );
  return { client, transport };
}
