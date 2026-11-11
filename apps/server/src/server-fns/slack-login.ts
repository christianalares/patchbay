import {
  slackLoginApproveSchema,
  slackLoginIdSchema,
  slackLoginSelectSchema,
} from "@patchbay/contracts";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { result } from "./result";

export const approve = createServerFn({ method: "POST" })
  .validator(slackLoginApproveSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.slackLogin.approve(
        authority,
        context.origin,
        data,
      );
    });
  });
export const status = createServerFn({ method: "GET" })
  .validator(slackLoginIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.slackLogin.status(
        authority,
        context.origin,
        data,
      );
    });
  });
export const select = createServerFn({ method: "POST" })
  .validator(slackLoginSelectSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.slackLogin.select(
        authority,
        context.origin,
        data,
      );
    });
  });
export const cancel = createServerFn({ method: "POST" })
  .validator(slackLoginIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.slackLogin.cancel(
        authority,
        context.origin,
        data,
      );
    });
  });
