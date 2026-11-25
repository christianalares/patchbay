import {
  connectionConsolidateSchema,
  connectionEditSchema,
  connectionIdSchema,
  connectionRemoveSchema,
  connectionScopeAddSchema,
  connectionScopeRemoveSchema,
  connectionScopeReplaceSchema,
  connectionSettingsSchema,
  slackAppRegistrationWriteSchema,
  slackCliSelectionSchema,
  upstreamOAuthConfigureSchema,
} from "@patchbay/contracts";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { result } from "./result";

export const list = createServerFn({ method: "GET" }).handler(({ context }) => {
  return result(async () => {
    const authority = await context.ownerAuth.authorize(getRequest().headers);
    return context.installation.connections.list(authority);
  });
});
export const slackCliProfiles = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.slackCli.list(authority);
    });
  },
);
export const connectSlack = createServerFn({ method: "POST" })
  .validator(slackCliSelectionSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.slackCli.connect(authority, data);
    });
  });
export const inspect = createServerFn({ method: "GET" })
  .validator(connectionIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.connections.inspect(authority, data.id);
    });
  });
export const create = createServerFn({ method: "POST" })
  .validator(connectionSettingsSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.connections.create(authority, data);
    });
  });
export const edit = createServerFn({ method: "POST" })
  .validator(connectionEditSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.connections.edit(authority, data);
    });
  });
export const probe = createServerFn({ method: "POST" })
  .validator(connectionIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.connections.probe(authority, data.id);
    });
  });
export const remove = createServerFn({ method: "POST" })
  .validator(connectionRemoveSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.connections.remove(
        authority,
        data.id,
        data.revision,
      );
    });
  });

export const oauthStatus = createServerFn({ method: "GET" })
  .validator(connectionIdSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.upstreamOAuth.status(
        authority,
        data.id,
        context.origin,
      );
    });
  });
export const configureOAuth = createServerFn({ method: "POST" })
  .validator(upstreamOAuthConfigureSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.upstreamOAuth.configure(
        authority,
        context.origin,
        context.upstreamOAuthDevelopment,
        data,
      );
    });
  });

export const addScope = createServerFn({ method: "POST" })
  .validator(connectionScopeAddSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.connections.addScope(authority, data);
    });
  });
export const removeScope = createServerFn({ method: "POST" })
  .validator(connectionScopeRemoveSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.connections.removeScope(authority, data);
    });
  });
export const replaceScope = createServerFn({ method: "POST" })
  .validator(connectionScopeReplaceSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.connections.replaceScope(authority, data);
    });
  });
export const consolidate = createServerFn({ method: "POST" })
  .validator(connectionConsolidateSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.connections.consolidate(authority, data);
    });
  });

export const slackApp = createServerFn({ method: "GET" }).handler(
  ({ context }) => {
    return result(async () => {
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.upstreamOAuth.appRegistration(authority);
    });
  },
);
export const saveSlackApp = createServerFn({ method: "POST" })
  .validator(slackAppRegistrationWriteSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      context.ownerAuth.assertBrowserMutation(getRequest().headers);
      const authority = await context.ownerAuth.authorize(getRequest().headers);
      return context.installation.upstreamOAuth.saveAppRegistration(
        authority,
        data,
      );
    });
  });
