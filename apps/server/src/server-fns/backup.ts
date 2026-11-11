import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { result } from "./result";

export const status = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      authority.assert();
      return {
        ...context.installation.backup.status(),
        origin: context.origin,
        repairs: context.installation.restore.status(authority),
      };
    });
  },
);
