import {
  toolClassificationWriteSchema,
  toolPolicyInventorySchema,
  toolPolicySaveSchema,
  toolPolicyWriteSchema,
} from "@patchbay/contracts";
import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { result } from "./result";

export const inventory = createServerFn({ method: "GET" })
  .validator(toolPolicyInventorySchema)
  .handler(({ context, data }) => {
    setResponseHeader("Cache-Control", "no-store");
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.toolPolicies.inventory(authority, data);
    });
  });
export const write = createServerFn({ method: "POST" })
  .validator(toolPolicyWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.toolPolicies.write(authority, data);
    });
  });
export const classify = createServerFn({ method: "POST" })
  .validator(toolClassificationWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.toolPolicies.classify(authority, data);
    });
  });

export const save = createServerFn({ method: "POST" })
  .validator(toolPolicySaveSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.toolPolicies.save(authority, data);
    });
  });
