import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { result } from "./result";
export const registrations = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.consumer.registrations(authority);
    });
  },
);
export const removeRegistration = createServerFn({ method: "POST" })
  .validator(z.strictObject({ id: z.string().min(1).max(256) }))
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.consumer.removeRegistration(
        authority,
        data.id,
      );
    });
  });
