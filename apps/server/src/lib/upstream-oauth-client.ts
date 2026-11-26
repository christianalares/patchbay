import { failureSchema } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import type { z } from "zod";
import { OwnerRequestError } from "./owner-client";

export async function upstreamOAuthRequest<T>(
  id: string,
  path: string,
  schema: z.ZodType<T>,
  input?: unknown,
  workspaceId?: string,
) {
  const api = workspaceId
    ? `/api/workspaces/${encodeURIComponent(workspaceId)}`
    : "/api/management/v1";
  const response = await fetch(
    `${api}/connections/${encodeURIComponent(id)}/oauth${path}`,
    {
      method: input === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Patchbay-Request": "1",
      },
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    },
  );
  const [error, body] = await tryCatch((): Promise<unknown> => {
    return response.json();
  });
  if (error || !response.ok) {
    const failure = failureSchema.safeParse(body);
    throw new OwnerRequestError(
      failure.success ? failure.data.error.code : "OPERATION_FAILED",
      failure.success
        ? failure.data.error.message
        : "Authorization could not be confirmed. Return to Connections and start again.",
    );
  }
  return schema.parse(body);
}
