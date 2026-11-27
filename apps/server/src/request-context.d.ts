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
          | "clientAuthority"
          | "connectionAuthority"
          | "currentWorkspace"
          | "invitations"
          | "readConfirmation"
          | "workspaces"
        > | null;
        ownerAuth: OwnerAdapter;
        peer: string;
        origin: string;
        consumerOrigin: string;
        publicConsumer:
          | Extract<
              Awaited<ReturnType<typeof readConfiguration>>["publicIngress"],
              { kind: "access-group" }
            >
          | undefined;
        upstreamOAuthDevelopment: boolean;
      };
    };
  }
}
