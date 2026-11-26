import type { Installation } from "@patchbay/services";
import type { createCollaborativeAdapter } from "../runtime/collaborative-adapter";
import type { readConfiguration } from "../runtime/configuration";
import type { OwnerAdapter } from "../runtime/owner-adapter";

declare module "@tanstack/react-router" {
  interface Register {
    server: {
      requestContext: {
        installation: Installation;
        collaborative: ReturnType<typeof createCollaborativeAdapter>;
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
