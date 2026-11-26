import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type {} from "../request-context";
import { result } from "./result";

export const workspace = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    return result(async () => {
      const { headers } = getRequest();
      return context.collaborativeAuth?.currentWorkspace(headers) ?? null;
    });
  },
);

export const operatorConfirmation = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    return result(async () => {
      const { headers } = getRequest();
      return context.collaborativeAuth?.readConfirmation(headers) ?? null;
    });
  },
);
