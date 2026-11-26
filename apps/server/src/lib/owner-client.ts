import { failureSchema } from "@patchbay/contracts";
import { createAuthClient } from "better-auth/react";
import { RequestResultError } from "./request-result";

export {
  RequestResultError as OwnerRequestError,
  unwrapRequestResult as unwrapOwnerResult,
} from "./request-result";

export const ownerAuthClient = createAuthClient({
  fetchOptions: {
    headers: { "X-Patchbay-Request": "1" },
    credentials: "same-origin",
  },
});

export function authError(error: unknown) {
  const parsed = failureSchema.safeParse({ error });
  return parsed.success
    ? new RequestResultError(parsed.data.error.code, parsed.data.error.message)
    : new RequestResultError(
        "AUTH_UNAVAILABLE",
        "Owner authentication could not be confirmed. Try again.",
      );
}
