import {
  Client,
  discoverOAuthServerInfo,
  InsufficientScopeError,
  ProtocolError,
  refreshAuthorization,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { OperationError, tryCatch } from "@patchbay/utils";
import { z } from "zod";
import {
  consumerFetch,
  consumerStatus,
  consumerTarget,
  validateDiscovery,
} from "./consumer-network.js";
import {
  type ConsumerFlags,
  type ConsumerProfile,
  consumerStorage,
} from "./consumer-profile.js";
import { readJsonInput } from "./terminal-input.js";

type ToolFlags = ConsumerFlags & {
  query?: string;
  "connection-id"?: string;
  "tool-id"?: string;
  "input-stdin"?: boolean;
  cursor?: string;
  limit?: string;
  json?: boolean;
};
export async function consumerTools(operation: string, flags: ToolFlags) {
  const storage = await consumerStorage(flags);
  const { profile, target } = await prepareConsumer(storage, flags);
  const client = new Client(
    { name: "Patchbay consumer CLI", version: "0.1.0" },
    {
      capabilities: {},
      inputRequired: { autoFulfill: false },
      enforceStrictCapabilities: true,
      supportedProtocolVersions: ["2026-07-28"],
      versionNegotiation: {
        mode: { pin: "2026-07-28" },
        probe: { maxRetries: 0 },
      },
    },
  );
  const transport = new StreamableHTTPClientTransport(
    new URL(target.resource),
    {
      authProvider: { token: async () => profile.tokens?.access_token },
      requestInit: { redirect: "error" },
      fetch: consumerFetch(target),
      onInsufficientScope: "throw",
      reconnectionOptions: {
        maxRetries: 0,
        initialReconnectionDelay: 100,
        maxReconnectionDelay: 100,
        reconnectionDelayGrowFactor: 1,
      },
    },
  );
  let dispatched = false;
  try {
    await client.connect(transport);
    const listed = await client.listTools();
    const name = `patchbay.${operation}`;
    const definition = listed.tools.find((tool) => tool.name === name);
    if (!definition) {
      throw new OperationError(
        "CONSUMER_TOOL_UNAVAILABLE",
        "The installation does not expose this Patchbay operation. Check the server version.",
      );
    }
    let input: Record<string, unknown>;
    if (operation === "call") {
      if (!flags["input-stdin"]) {
        throw new OperationError(
          "INPUT_REQUIRED",
          "consumer call requires --input-stdin with {connectionId,toolId,definitionFingerprint,arguments}. Never put tool arguments or credentials in argv.",
        );
      }
      const value = await readJsonInput();
      input = z.record(z.string(), z.unknown()).parse(value);
    } else if (operation === "describe") {
      input = {
        connectionId: flags["connection-id"],
        toolId: flags["tool-id"],
      };
    } else {
      input = {
        ...(flags.query === undefined ? {} : { query: flags.query }),
        ...(flags["connection-id"] === undefined
          ? {}
          : { connectionId: flags["connection-id"] }),
        ...(flags.cursor === undefined ? {} : { cursor: flags.cursor }),
        ...(flags.limit === undefined ? {} : { limit: Number(flags.limit) }),
      };
    }
    dispatched = operation === "call";
    const result = await client.callTool(
      { name, arguments: input },
      { toolDefinition: definition, timeout: 65000, maxTotalTimeout: 65000 },
    );
    if (flags.json) {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    } else {
      for (const content of result.content) {
        if (content.type === "text") {
          process.stdout.write(`${content.text}\n`);
        } else {
          process.stdout.write(`${JSON.stringify(content)}\n`);
        }
      }
      if (
        result.content.length === 0 &&
        result.structuredContent !== undefined
      ) {
        process.stdout.write(
          `${JSON.stringify(result.structuredContent, null, 2)}\n`,
        );
      }
    }
    if (result.isError) {
      process.exitCode = 1;
    }
  } catch (error) {
    if (
      error instanceof UnauthorizedError ||
      error instanceof InsufficientScopeError
    ) {
      throw reEnrollment(dispatched);
    }
    if (error instanceof OperationError) {
      throw error;
    }
    if (error instanceof ProtocolError) {
      const data = z
        .object({
          code: z.string().regex(/^[A-Z_]{1,64}$/),
          correlationId: z.uuid().optional(),
          mayHaveExecuted: z.boolean().optional(),
        })
        .safeParse(error.data);
      if (data.success) {
        throw new OperationError(
          data.data.code,
          `Consumer operation failed${data.data.correlationId ? ` (correlation ${data.data.correlationId})` : ""}. Refresh search/describe and check current Access Group permissions.${data.data.mayHaveExecuted ? " The tool may have executed. Check provider state before repeating." : ""}`,
        );
      }
    }
    throw new OperationError(
      "CONSUMER_REQUEST_FAILED",
      `Consumer request failed with normal TLS verification. Check the installation and network.${dispatched ? " The tool may have executed. Check provider state before repeating; no automatic retry occurred." : ""}`,
    );
  } finally {
    const [error] = await tryCatch(() => client.close());
    if (error) {
      process.stderr.write("Consumer connection cleanup was unconfirmed.\n");
    }
  }
}
export function reEnrollment(dispatched = false) {
  return new OperationError(
    "CONSUMER_REENROLL_REQUIRED",
    `Consumer authority is unavailable, expired or revoked. Use consumer logout, then consumer login --resource URL --profile NAME and complete browser enrollment again. Unattended commands never open consent.${dispatched ? " The tool may have executed. Check provider state before repeating; no automatic retry occurred." : ""}`,
  );
}

async function prepareConsumer(
  storage: Awaited<ReturnType<typeof consumerStorage>>,
  flags: ConsumerFlags,
) {
  const unlock = await storage.lock();
  let retainLock = false;
  try {
    const saved = await storage.read();
    if (!saved?.tokens || !saved.client) {
      throw reEnrollment();
    }
    let profile: ConsumerProfile = saved;
    const target = consumerTarget(profile.resource, profile.development);
    if (
      (flags.resource && flags.resource !== target.resource) ||
      saved.tokens.issuer !== target.issuer ||
      saved.client.issuer !== target.issuer ||
      profile.issuer !== target.issuer
    ) {
      throw new OperationError(
        "CONSUMER_TARGET_MISMATCH",
        "A consumer profile belongs to one exact issuer/resource. Enroll a separate profile for another group or installation.",
      );
    }
    await consumerStatus(target, profile);
    const fetchFn = consumerFetch(target);
    const discovery = await discoverOAuthServerInfo(target.resource, {
      resourceMetadataUrl: new URL(target.metadata),
      fetchFn,
    });
    const metadata = validateDiscovery(target, discovery);
    if (
      profile.expiresAt !== undefined &&
      profile.expiresAt <= Date.now() + 60000
    ) {
      if (!saved.tokens.refresh_token) {
        throw reEnrollment();
      }
      const clientInformation = saved.client;
      const refreshToken = saved.tokens.refresh_token;
      delete profile.tokens;
      delete profile.expiresAt;
      // A consumed or lost rotation must never leave a replayable token on disk.
      await storage.write(profile);
      const [refreshError, tokens] = await tryCatch(() =>
        refreshAuthorization(target.issuer, {
          metadata,
          clientInformation,
          refreshToken,
          resource: target.resource,
          fetchFn,
        }),
      );
      if (refreshError) {
        throw new OperationError(
          "CONSUMER_REFRESH_UNCERTAIN",
          "Refresh failed or its result was lost. This profile cannot replay the previous refresh token. Use consumer logout, then consumer login and complete browser enrollment again.",
        );
      }
      profile = {
        ...profile,
        tokens: { ...tokens, token_type: "Bearer", issuer: target.issuer },
        ...(tokens.expires_in === undefined
          ? {}
          : { expiresAt: Date.now() + tokens.expires_in * 1000 }),
      };
      const [persistenceError] = await tryCatch(() => storage.write(profile));
      if (persistenceError) {
        retainLock = true;
        throw new OperationError(
          "CONSUMER_REFRESH_UNCERTAIN",
          "Refresh may have rotated but could not be durably saved. Do not retry old tokens. Use consumer logout/login to enroll again.",
        );
      }
    }
    return { profile, target };
  } finally {
    await unlock(retainLock);
  }
}
