import type { UpstreamOAuthSetup } from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { validateTarget } from "./upstream-target.js";

export function assertWorkspaceConnectionNetwork(
  workspaceId: string | null,
  settings: {
    endpoint: string;
    network: string;
    allowPlaintextCredentials: boolean;
  },
  hasCredentials = false,
) {
  if (!workspaceId) {
    return;
  }
  if (settings.network !== "public" || settings.allowPlaintextCredentials) {
    throw new OperationError(
      "WORKSPACE_NETWORK_FORBIDDEN",
      "Workspace Connections can use only public destinations.",
    );
  }
  validateTarget({ ...settings, network: "public" }, hasCredentials);
}

export function assertWorkspaceOAuthNetwork(
  workspaceId: string | null,
  setup: UpstreamOAuthSetup,
) {
  if (!workspaceId) {
    return;
  }

  for (const target of [
    setup.authorizationEndpoint,
    setup.tokenEndpoint,
    setup.metadataEndpoint,
    setup.resourceMetadataEndpoint,
    setup.registrationEndpoint,
  ]) {
    if (target) {
      assertWorkspaceConnectionNetwork(
        workspaceId,
        {
          endpoint: target.url,
          network: target.network,
          allowPlaintextCredentials: target.allowLoopbackHttp,
        },
        true,
      );
    }
  }
  validateTarget(
    {
      endpoint: setup.issuer,
      network: "public",
      allowPlaintextCredentials: false,
    },
    true,
  );
}
