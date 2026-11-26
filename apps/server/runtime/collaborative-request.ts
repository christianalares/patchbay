import { OperationError } from "@patchbay/utils";

export function assertCollaborativeMutation(headers: Headers, origin: string) {
  if (
    headers.has("authorization") ||
    headers.get("origin") !== origin ||
    headers.get("sec-fetch-site") === "cross-site" ||
    headers.get("x-patchbay-request") !== "1" ||
    headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
      "application/json"
  ) {
    throw new OperationError(
      "FORBIDDEN",
      "Submit this request from the configured dashboard origin.",
    );
  }
}
