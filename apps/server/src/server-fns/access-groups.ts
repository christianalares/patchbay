import {
  accessGroupCreateSchema,
  accessGroupGrantRemoveSchema,
  accessGroupGrantSchema,
  accessGroupIdSchema,
  accessGroupRenameSchema,
  accessGroupWriteSchema,
} from "@patchbay/contracts";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { result } from "./result";

export const list = createServerFn({ method: "GET" }).handler(({ context }) => {
  return result(async () => {
    const authority = await context.ownerAuth.authorize(getRequest().headers);
    return context.installation.accessGroups.list(authority);
  });
});
export const inspect = createServerFn({ method: "GET" })
  .validator(accessGroupIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.accessGroups.inspect(authority, data.id);
    });
  });
export const create = createServerFn({ method: "POST" })
  .validator(accessGroupCreateSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.accessGroups.create(authority, data);
    });
  });
export const rename = createServerFn({ method: "POST" })
  .validator(accessGroupRenameSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.accessGroups.rename(authority, data);
    });
  });
export const remove = createServerFn({ method: "POST" })
  .validator(accessGroupWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.accessGroups.remove(authority, data);
    });
  });
export const grant = createServerFn({ method: "POST" })
  .validator(accessGroupGrantSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.accessGroups.grant(authority, data);
    });
  });
export const removeGrant = createServerFn({ method: "POST" })
  .validator(accessGroupGrantRemoveSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.accessGroups.removeGrant(authority, data);
    });
  });
