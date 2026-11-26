import {
  failureSchema,
  githubAuthorizationSchema,
  type operatorConfirmationInputSchema,
  type operatorSetupSchema,
} from "@patchbay/contracts";
import { mutationOptions } from "@tanstack/react-query";
import { z } from "zod";

async function post(
  operation: "setup" | "login" | "confirm-operator" | "logout",
  input: unknown = {},
) {
  const response = await fetch(`/api/identity/${operation}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Patchbay-Request": "1" },
    body: JSON.stringify(input),
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    const failure = failureSchema.safeParse(body);
    throw new Error(
      failure.success
        ? failure.data.error.message
        : "The request could not be completed. Try again.",
    );
  }

  return body;
}

export function setup() {
  return mutationOptions({
    mutationFn: async (input: z.input<typeof operatorSetupSchema>) => {
      const body = await post("setup", input);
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
export function confirmOperator() {
  return mutationOptions({
    mutationFn: async (
      input: z.input<typeof operatorConfirmationInputSchema>,
    ) => {
      const body = await post("confirm-operator", input);
      return completed.parse(body);
    },
  });
}

export function logout() {
  return mutationOptions({
    mutationFn: async () => {
      const body = await post("logout");
      return completed.parse(body);
    },
  });
}
