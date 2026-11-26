import {
  failureSchema,
  githubAuthorizationSchema,
  type OperatorProofPurpose,
  type operatorConfirmationInputSchema,
  type operatorSetupSchema,
} from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { mutationOptions } from "@tanstack/react-query";
import { z } from "zod";
import { clearProtectedQueries } from "../lib/protected-cache";
import { RequestResultError } from "../lib/request-result";
import { queryOptions } from "../queries";

async function post(
  operation:
    | OperatorProofPurpose
    | "login"
    | "confirm-operator"
    | "confirm-recovery"
    | "logout",
  input: unknown = {},
) {
  const response = await fetch(`/api/identity/${operation}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Patchbay-Request": "1" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const [parseError, body] = await tryCatch(
      (): Promise<unknown> => response.json(),
    );
    if (!parseError) {
      const failure = failureSchema.safeParse(body);
      if (failure.success) {
        const { code, message } = failure.data.error;
        throw new RequestResultError(code, message);
      }
    }

    throw new Error(
      response.status === 413
        ? "The request is too large. Check the information entered and try again."
        : "The request could not be completed. Check your connection and try again.",
    );
  }

  const body: unknown = await response.json();
  return body;
}

export function setup(purpose: OperatorProofPurpose) {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof operatorSetupSchema>) => {
      const body = await post(purpose, input);
      return githubAuthorizationSchema.parse(body);
    },
  });
}

export function login() {
  return mutationOptions({
    mutationFn: async () => {
      const body = await post("login");
      return githubAuthorizationSchema.parse(body);
    },
  });
}

const completed = z.object({ success: z.literal(true) });
export function confirmOperator(purpose: OperatorProofPurpose) {
  return mutationOptions({
    mutationFn: async (
      input: z.input<typeof operatorConfirmationInputSchema>,
    ) => {
      const body = await post(
        purpose === "setup" ? "confirm-operator" : "confirm-recovery",
        input,
      );
      return completed.parse(body);
    },
    onSuccess: (_data, _input, _result, context) => {
      context.client.removeQueries(
        queryOptions.identity.operatorConfirmation(purpose),
      );
    },
  });
}

export function logout() {
  return mutationOptions({
    mutationFn: async () => {
      const body = await post("logout");
      return completed.parse(body);
    },
    onSuccess: (_data, _input, _result, context) => {
      clearProtectedQueries(context.client);
    },
  });
}
