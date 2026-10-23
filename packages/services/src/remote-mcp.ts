import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { ConnectionSettings } from "@patchbay/contracts";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { prepareTools } from "./tool-preparation.js";
import { createTargetFetch } from "./upstream-target.js";

export async function discoverRemoteTools(
  settings: ConnectionSettings,
  secret: string | null,
  targetRevision: number,
  signal: AbortSignal,
  assertCurrent: () => void,
) {
  const client = new Client(
    {
      name: "Patchbay Connection probe",
      version: "0.1.0",
    },
    {
      capabilities: {},
      inputRequired: {
        autoFulfill: false,
      },
      enforceStrictCapabilities: true,
      versionNegotiation:
        settings.protocolVersion === "2026-07-28"
          ? {
              mode: {
                pin: "2026-07-28",
              },
              probe: {
                maxRetries: 0,
              },
            }
          : {
              mode: "legacy",
            },
      supportedProtocolVersions: [settings.protocolVersion],
      jsonSchemaValidator: {
        getValidator() {
          throw new Error("Tool schemas require bounded worker preparation");
        },
      },
    },
  );
  const headers = new Headers();
  if (secret && settings.credential.type === "bearer") {
    headers.set("Authorization", `Bearer ${secret}`);
  }

  if (secret && settings.credential.type === "header") {
    headers.set(settings.credential.headerName, secret);
  }
  let outboundFailure: OperationError | undefined;
  const boundedFetch = createTargetFetch(settings, signal, assertCurrent);
  const transport = new StreamableHTTPClientTransport(
    new URL(settings.endpoint),
    {
      requestInit: {
        headers,
        redirect: "error",
      },
      fetch: async (...args) => {
        const [error, response] = await tryCatch(() => {
          return boundedFetch(...args);
        });

        if (error) {
          outboundFailure = isOperationError(error)
            ? error
            : new OperationError(
                "UPSTREAM_UNAVAILABLE",
                "Could not reach the upstream. Check DNS, TLS, network access and the saved endpoint.",
              );
          throw outboundFailure;
        }

        return response;
      },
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
  const options = {
    signal,
    timeout: 10_000,
    maxTotalTimeout: 10_000,
    resetTimeoutOnProgress: false,
  };
  const [error, tools] = await tryCatch(async () => {
    await client.connect(transport, options);
    const list: unknown[] = [];
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < 32; page += 1) {
      // Public request avoids listTools' cache and synchronous x-mcp-header scan/logging.
      const result = await client.request(
        {
          method: "tools/list",
          params: {
            ...(cursor === undefined
              ? {}
              : {
                  cursor,
                }),
          },
        },
        options,
      );
      list.push(...result.tools);
      if (list.length > 2_000) {
        throw invalid();
      }

      if (result.nextCursor === undefined) {
        return prepareTools(
          list,
          targetRevision,
          signal,
          settings.credential.type === "header"
            ? settings.credential.headerName
            : settings.credential.type === "bearer"
              ? "Authorization"
              : null,
        );
      }
      cursor = result.nextCursor;
      if (seen.has(cursor)) {
        throw invalid();
      }
      seen.add(cursor);
    }
    throw invalid();
  });

  await client.close();
  if (error) {
    if (signal.aborted) {
      throw new OperationError(
        "CALL_TIMEOUT",
        "Discovery timed out or was cancelled. Check the endpoint and retry explicitly.",
      );
    }

    if (outboundFailure) {
      throw outboundFailure;
    }

    if (isOperationError(error)) {
      throw error;
    }
    throw invalid();
  }

  return tools;
}

function invalid() {
  return new OperationError(
    "UPSTREAM_INVALID_RESULT",
    "The upstream did not return a complete supported MCP tool inventory. Check the selected protocol revision and upstream configuration.",
  );
}
