import { isIP } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { accessGroupIdSchema } from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";

export const defaultServerPort = 7331;

export async function readServerConfiguration(
  args: string[],
  env: NodeJS.ProcessEnv,
) {
  const [error, parsed] = await tryCatch(() => {
    return parseArgs({
      args,
      options: {
        "data-dir": { type: "string" },
        "slackcli-file": { type: "string" },
        "dev-upstream-oauth": { type: "boolean" },
        "dev-catalog": { type: "boolean" },
        "dev-consumer-oauth": { type: "boolean" },
        port: { type: "string" },
        host: { type: "string" },
        origin: { type: "string" },
        "public-origin": { type: "string" },
        "public-access-group": { type: "string" },
        "public-port": { type: "string" },
        "activity-trusted-proxies": { type: "string" },
      },
    });
  });

  if (error) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Invalid serve options. Run patchbay serve --help for supported options.",
    );
  }

  const rawPort =
    parsed.values.port ?? env.PATCHBAY_PORT ?? String(defaultServerPort);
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

  const rawActivityProxies =
    parsed.values["activity-trusted-proxies"] ??
    env.PATCHBAY_ACTIVITY_TRUSTED_PROXIES;
  const activityTrustedProxies =
    rawActivityProxies?.split(",").map((address) => address.trim()) ?? [];
  if (
    activityTrustedProxies.length > 32 ||
    activityTrustedProxies.some(
      (address) => !isIP(address) || address.includes("%"),
    )
  ) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Set --activity-trusted-proxies or PATCHBAY_ACTIVITY_TRUSTED_PROXIES to a comma-separated list of at most 32 proxy IP addresses.",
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

  const slackCliWorkspaceFile =
    parsed.values["slackcli-file"] ??
    join(homedir(), ".config", "slackcli", "workspaces.json");
  if (!slackCliWorkspaceFile.trim() || slackCliWorkspaceFile.includes("\0")) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Set --slackcli-file to a non-empty file path.",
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
  let publicIngress:
    | { origin: string; accessGroupId: string; port: number }
    | undefined;
  const publicOptions = [
    parsed.values["public-origin"],
    parsed.values["public-access-group"],
    parsed.values["public-port"],
  ];
  if (publicOptions.some((value) => value !== undefined)) {
    const rawOrigin = parsed.values["public-origin"] ?? "";
    const group = accessGroupIdSchema.safeParse({
      id: parsed.values["public-access-group"],
    });
    const publicPort = Number(parsed.values["public-port"]);
    if (
      !publicOptions.every((value) => value !== undefined) ||
      !URL.canParse(rawOrigin) ||
      !group.success ||
      !/^\d+$/.test(parsed.values["public-port"] ?? "") ||
      !Number.isInteger(publicPort) ||
      publicPort < 1 ||
      publicPort > 65535 ||
      publicPort === port
    ) {
      throw new OperationError(
        "CONFIG_INVALID",
        "Public ingress requires --public-origin, --public-access-group and a distinct valid --public-port together.",
      );
    }
    const publicOrigin = new URL(rawOrigin);
    if (
      publicOrigin.protocol !== "https:" ||
      publicOrigin.username ||
      publicOrigin.password ||
      publicOrigin.pathname !== "/" ||
      publicOrigin.search ||
      publicOrigin.hash ||
      publicOrigin.origin === parsedOrigin.origin
    ) {
      throw new OperationError(
        "CONFIG_INVALID",
        "The public origin must be a distinct HTTPS origin without credentials, path, query or fragment.",
      );
    }
    publicIngress = {
      origin: publicOrigin.origin,
      accessGroupId: group.data.id,
      port: publicPort,
    };
  }
  return {
    activityTrustedProxies,
    publicIngress,
    slackCliWorkspaceFile: resolve(slackCliWorkspaceFile),
    devCatalog,
    devConsumerOAuth,
    devUpstreamOAuth,
    port,
    host,
    origin: parsedOrigin.origin,
    originExplicit: explicitOrigin !== undefined,
    dataDir: resolve(dataDir),
  };
}
