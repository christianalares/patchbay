export const consumerScopes = ["mcp", "offline_access"];
export const consumerAuthMethods = [
  "none",
  "client_secret_basic",
  "client_secret_post",
] as const;
export const consumerContentSecurityPolicy =
  "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

import type { Installation } from "@patchbay/services";

export type ConsumerService = Omit<Installation["consumer"], "protocol">;
export type UserClients = NonNullable<Installation["userClients"]>;
export type ConsumerProtocolService = Pick<
  ConsumerService,
  | "configure"
  | "records"
  | "cookieKey"
  | "revoke"
  | "activeClientIds"
  | "pruneRegistrations"
  | "coordinator"
  | "reserve"
> & {
  binding: (
    id: string,
  ) =>
    | Pick<
        NonNullable<ReturnType<ConsumerService["binding"]>>,
        "id" | "clientId" | "resource" | "expiresAt"
      >
    | undefined;
};

export type ConsumerProtocolProfile = {
  acceptsResource: (resource: unknown) => boolean;
  accountAvailable: (id: string) => boolean;
} & (
  | { kind: "personal" }
  | {
      kind: "group";
      groupAccountForResource: (resource: unknown) => string | undefined;
    }
);
