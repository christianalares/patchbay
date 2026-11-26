import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type {} from "../request-context";

export const workspace = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    return context.collaborative?.readWorkspace(getRequest().headers) ?? null;
  },
);

export const operatorConfirmation = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    return (
      context.collaborative?.readConfirmation(getRequest().headers) ?? null
    );
  },
);
