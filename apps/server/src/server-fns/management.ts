import {
  managementCredentialCreateSchema,
  managementCredentialIdSchema,
  ownerChangeSchema,
} from "@patchbay/contracts";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { result } from "./result";

export const list = createServerFn({ method: "GET" }).handler(({ context }) => {
  return result(async () => {
    const authority = await context.ownerAuth.authorize(getRequest().headers);
    return context.installation.management.list(authority);
  });
});
export const create = createServerFn({ method: "POST" })
  .validator(managementCredentialCreateSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.management.create(
        authority,
        data,
        context.peer,
      );
    });
  });
export const revoke = createServerFn({ method: "POST" })
  .validator(managementCredentialIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(
        getRequest().headers,
        true,
      );
      return context.installation.management.revoke(authority, data);
    });
  });
export const changeOwner = createServerFn({ method: "POST" })
  .validator(ownerChangeSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(
        getRequest().headers,
        true,
      );
      return context.installation.owner.change(authority, data, context.peer);
    });
  });
export const logoutAll = createServerFn({ method: "POST" }).handler(
  ({ context }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(
        getRequest().headers,
        true,
      );
      return context.installation.owner.logoutAll(authority);
    });
  },
);
