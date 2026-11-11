import { failureSchema } from "@patchbay/contracts";
import { createAuthClient } from "better-auth/react";

export const ownerAuthClient = createAuthClient({
  fetchOptions: {
    headers: { "X-Patchbay-Request": "1" },
    credentials: "same-origin",
  },
});

export class OwnerRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function unwrapOwnerResult<T>(
  result:
    | { ok: true; data: T }
    | { ok: false; error: { code: string; message: string } },
) {
  if (!result.ok) {
    throw new OwnerRequestError(result.error.code, result.error.message);
  }
  return result.data;
}

export function authError(error: unknown) {
  const parsed = failureSchema.safeParse({ error });
  return parsed.success
    ? new OwnerRequestError(parsed.data.error.code, parsed.data.error.message)
    : new OwnerRequestError(
        "AUTH_UNAVAILABLE",
        "Owner authentication could not be confirmed. Try again.",
      );
}
