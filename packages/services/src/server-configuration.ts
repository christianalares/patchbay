import { isIP } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { OperationError, tryCatch } from "@patchbay/utils";

export async function readServerConfiguration(
  args: string[],
  env: NodeJS.ProcessEnv,
) {
  const [error, parsed] = await tryCatch(() => {
    return parseArgs({
      args,
      options: {
        "data-dir": { type: "string" },
        "dev-upstream-oauth": { type: "boolean" },
        "dev-catalog": { type: "boolean" },
        "dev-consumer-oauth": { type: "boolean" },
        port: { type: "string" },
        host: { type: "string" },
        origin: { type: "string" },
      },
    });
  });

  if (error) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Invalid serve options. Run patchbay serve --help for supported options.",
    );
  }

  const rawPort = parsed.values.port ?? env.PATCHBAY_PORT ?? "3000";
  const port = Number(rawPort);

  if (
    !/^\d+$/.test(rawPort) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Port must be an integer from 1 to 65535. Set --port or PATCHBAY_PORT.",
    );
  }

  const host = parsed.values.host ?? env.PATCHBAY_HOST ?? "127.0.0.1";
  const explicitOrigin = parsed.values.origin ?? env.PATCHBAY_ORIGIN;
  const hostLabels = host.endsWith(".") ? host.slice(0, -1) : host;
  const validHostname =
    host.length <= 253 &&
    hostLabels.split(".").every((label) => {
      return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label);
    });

  if (!isIP(host) && !validHostname) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Set --host or PATCHBAY_HOST to a valid IP address or hostname.",
    );
  }

  const dataDir =
    parsed.values["data-dir"] ??
    env.PATCHBAY_DATA_DIR ??
    join(homedir(), ".patchbay");

  if (!dataDir.trim() || dataDir.includes("\0")) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Set --data-dir or PATCHBAY_DATA_DIR to a non-empty directory path.",
    );
  }

  if (!["127.0.0.1", "localhost", "::1"].includes(host) && !explicitOrigin) {
    throw new OperationError(
      "CONFIG_INVALID",
      "A non-loopback host requires an explicit --origin or PATCHBAY_ORIGIN, for example https://patchbay.example.",
    );
  }

  const [originError, parsedOrigin] = await tryCatch(
    () => new URL(explicitOrigin ?? `http://localhost:${port}`),
  );

  if (
    originError ||
    !["http:", "https:"].includes(parsedOrigin.protocol) ||
    parsedOrigin.username ||
    parsedOrigin.password ||
    parsedOrigin.pathname !== "/" ||
    parsedOrigin.search ||
    parsedOrigin.hash
  ) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Set --origin or PATCHBAY_ORIGIN to an HTTP(S) origin without credentials, path, query, or fragment.",
    );
  }

  const devUpstreamOAuth = parsed.values["dev-upstream-oauth"] ?? false;
  const devConsumerOAuth = parsed.values["dev-consumer-oauth"] ?? false;
  if (
    (devConsumerOAuth || devUpstreamOAuth) &&
    (!["127.0.0.1", "localhost", "::1"].includes(host) ||
      !["127.0.0.1", "localhost", "[::1]"].includes(parsedOrigin.hostname))
  ) {
    throw new OperationError(
      "CONFIG_INVALID",
      "OAuth development flags require both a literal loopback listening address and advertised host.",
    );
  }
  const devCatalog = parsed.values["dev-catalog"] ?? false;
  if (
    devCatalog &&
    (!["127.0.0.1", "::1"].includes(host) ||
      !["127.0.0.1", "[::1]"].includes(parsedOrigin.hostname))
  ) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Catalog development mode requires a literal loopback listener and origin.",
    );
  }
  return {
    devCatalog,
    devConsumerOAuth,
    devUpstreamOAuth,
    port,
    host,
    origin: parsedOrigin.origin,
    dataDir: resolve(dataDir),
  };
}
