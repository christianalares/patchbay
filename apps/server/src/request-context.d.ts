import type { Installation } from "@patchbay/services";

declare module "@tanstack/react-router" {
  interface Register {
    server: { requestContext: { installation: Installation } };
  }
}
