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
