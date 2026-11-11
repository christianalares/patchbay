import {
  catalogCreateSchema,
  catalogCreateWriteSchema,
  catalogForkSchema,
  catalogGuidanceSchema,
  catalogLocalWithdrawSchema,
  catalogSourcePreviewSchema,
  catalogSourceWriteSchema,
  catalogUpdateCancelSchema,
  catalogUpdatePreviewSchema,
} from "@patchbay/contracts";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { result } from "./result";
export const guidance = createServerFn({ method: "POST" })
  .validator(catalogGuidanceSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.guidance(
        authority,
        context.origin,
        data,
      );
    });
  });
export const browse = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.browse(authority);
    });
  },
);
export const refresh = createServerFn({ method: "POST" }).handler(
  ({ context }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.refresh(
        authority,
        getRequest().signal,
      );
    });
  },
);
export const sourcePreview = createServerFn({ method: "POST" })
  .validator(catalogSourcePreviewSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.sourcePreview(authority, data);
    });
  });
export const configure = createServerFn({ method: "POST" })
  .validator(catalogSourceWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.configure(authority, data);
    });
  });
export const createPreview = createServerFn({ method: "POST" })
  .validator(catalogCreateSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.createPreview(authority, data);
    });
  });
export const create = createServerFn({ method: "POST" })
  .validator(catalogCreateWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.create(authority, data);
    });
  });
export const fork = createServerFn({ method: "POST" })
  .validator(catalogForkSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.fork(authority, data);
    });
  });
export const withdraw = createServerFn({ method: "POST" })
  .validator(catalogLocalWithdrawSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.withdrawLocal(authority, data);
    });
  });

export const updatePreview = createServerFn({ method: "POST" })
  .validator(catalogUpdatePreviewSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.updatePreview(authority, data);
    });
  });
export const updateAttempt = createServerFn({ method: "GET" })
  .validator(catalogUpdateCancelSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.catalog.updateAttempt(authority, data);
    });
  });
