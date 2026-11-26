import type {
  CollaborativeAuthentication,
  Installation,
} from "@patchbay/services";
import type { readConfiguration } from "../runtime/configuration";
import type { OwnerAdapter } from "../runtime/owner-adapter";

declare module "@tanstack/react-router" {
  interface Register {
    server: {
      requestContext: {
        installation: Installation;
        collaborativeAuth: Pick<
          CollaborativeAuthentication,
          | "connectionAuthority"
          | "currentWorkspace"
          | "invitations"
          | "readConfirmation"
          | "requireClientSession"
          | "workspaces"
        > | null;
        ownerAuth: OwnerAdapter;
        peer: string;
        origin: string;
        consumerOrigin: string;
        publicConsumer: Awaited<
          ReturnType<typeof readConfiguration>
        >["publicIngress"];
        upstreamOAuthDevelopment: boolean;
      };
    };
  }
}
