import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { OperationError, tryCatch } from "@patchbay/utils";

export async function readConfiguration(
  args: string[],
  env: NodeJS.ProcessEnv,
) {
  const [error, parsed] = await tryCatch(() => {
    return parseArgs({
      args,
      options: {
        "data-dir": { type: "string" },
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

  return {
    port,
    host,
    origin: parsedOrigin.origin,
    dataDir: resolve(
      parsed.values["data-dir"] ??
        env.PATCHBAY_DATA_DIR ??
        join(homedir(), ".patchbay"),
    ),
  };
}
