import { readServerConfiguration } from "@patchbay/services";
import { OperationError } from "@patchbay/utils";

export { readServerConfiguration as readConfiguration };

export function readCollaborativeConfiguration(
  config: Awaited<ReturnType<typeof readServerConfiguration>>,
  env: NodeJS.ProcessEnv,
) {
  const clientId = env.PATCHBAY_GITHUB_CLIENT_ID;
  const clientSecret = env.PATCHBAY_GITHUB_CLIENT_SECRET;
  if (
    !clientId ||
    !clientSecret ||
    !/^\S+$/.test(clientId) ||
    !/^\S+$/.test(clientSecret)
  ) {
    throw new OperationError(
      "CONFIG_INVALID",
      "A collaborative installation requires PATCHBAY_GITHUB_CLIENT_ID and PATCHBAY_GITHUB_CLIENT_SECRET together.",
    );
  }

  const origin = new URL(config.origin);
  if (
    !config.originExplicit ||
    (origin.protocol === "http:" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname))
  ) {
    throw new OperationError(
      "CONFIG_INVALID",
      "Configure the dashboard origin with --origin or PATCHBAY_ORIGIN. Use HTTPS or a loopback HTTP development address.",
    );
  }
  if (config.publicIngress || config.devConsumerOAuth) {
    throw new OperationError(
      "CONFIG_INVALID",
      "The collaborative installation has no consumer listener.",
    );
  }

  return { origin: origin.origin, clientId, clientSecret };
}

export type CollaborativeConfiguration = ReturnType<
  typeof readCollaborativeConfiguration
>;
