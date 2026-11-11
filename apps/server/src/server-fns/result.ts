import { tryCatch } from "@patchbay/utils";
import {
  getRequest,
  setResponseHeader,
  setResponseStatus,
} from "@tanstack/react-start/server";
import { ownerFailure, ownerFailureStatus } from "../../runtime/owner-failure";

export async function result<T>(operation: () => Promise<T>) {
  const [error, data] = await tryCatch(operation);
  if (error) {
    const failure = ownerFailure(error);
    // In-process page preloads retain the router's redirect/error response control flow.
    const request = getRequest();
    if (new URL(request.url).pathname.startsWith("/_serverFn/")) {
      setResponseStatus(ownerFailureStatus(failure.code));
      if (failure.retryAfterSeconds) {
        setResponseHeader("Retry-After", String(failure.retryAfterSeconds));
      }
    }
    return { ok: false as const, error: failure };
  }
  return { ok: true as const, data };
}
