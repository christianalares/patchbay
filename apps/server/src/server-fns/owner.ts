import { browserOwnerSetupSchema } from "@patchbay/contracts";
import { isOperationError, tryCatch } from "@patchbay/utils";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type {} from "../request-context";

async function result<T>(operation: () => Promise<T>) {
  const [error, data] = await tryCatch(operation);
  if (error) {
    return {
      ok: false as const,
      error: {
        code: isOperationError(error) ? error.code : "OPERATION_FAILED",
        message: isOperationError(error)
          ? error.message
          : "The operation could not be completed. Try again.",
      },
    };
  }
  return { ok: true as const, data };
}

export const current = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    const request = getRequest();
    return result(() => context.ownerAuth.currentOwner(request.headers));
  },
);
export const setup = createServerFn({ method: "POST" })
  .validator(browserOwnerSetupSchema)
  .handler(({ data, context }) => {
    const request = getRequest();
    return result(() =>
      context.ownerAuth.setup(data, request.headers, context.peer),
    );
  });
