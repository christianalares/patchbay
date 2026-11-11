import { z } from "zod";
import {
  oauthFetch,
  oauthInput,
  type preparedSetupSchema,
  tokenSchema,
} from "./upstream-oauth-profile.js";

const slackUserTokenSchema = tokenSchema.omit({ issuer: true }).extend({
  token_type: z.literal("user"),
});
const slackResponseSchema = z.looseObject({
  ok: z.literal(true),
  authed_user: z.record(z.string(), z.unknown()).optional(),
});

function slackUserTokens(value: unknown) {
  const response = slackResponseSchema.parse(value);
  const topLevel = response.token_type === "user";
  const tokens = slackUserTokenSchema.parse(
    topLevel ? response : response.authed_user,
  );
  // Slack's user-only endpoint may place scope beside the user's ID.
  // Do not borrow evidence from a different nested token.
  if (
    topLevel &&
    response.authed_user?.access_token !== undefined &&
    response.authed_user.access_token !== tokens.access_token
  ) {
    throw oauthInput();
  }
  const rawScope =
    tokens.scope ?? (topLevel ? response.authed_user?.scope : undefined);
  const scopeValue = tokenSchema.shape.scope.parse(rawScope);
  const scopes =
    scopeValue === undefined
      ? undefined
      : scopeValue.split(",").map((scope) => scope.trim());
  if (scopes?.some((scope) => !scope || /[\s"\\]/.test(scope))) {
    throw oauthInput();
  }
  return {
    access_token: tokens.access_token,
    token_type: "Bearer",
    ...(tokens.refresh_token === undefined
      ? {}
      : { refresh_token: tokens.refresh_token }),
    ...(tokens.expires_in === undefined
      ? {}
      : { expires_in: tokens.expires_in }),
    ...(scopes === undefined ? {} : { scope: scopes.join(" ") }),
  };
}

export function oauthTokenFetch(
  prepared: typeof preparedSetupSchema._output,
  development: boolean,
  signal: AbortSignal,
  assertCurrent: () => void,
) {
  const fetchToken = oauthFetch(
    prepared.setup.tokenEndpoint,
    development,
    "oauth",
    signal,
    assertCurrent,
  );
  return async (...args: Parameters<typeof fetchToken>) => {
    const response = await fetchToken(...args);
    if (!response.ok || prepared.setup.tokenResponseProfile !== "slack-user") {
      return response;
    }
    const value: unknown = await response.json();
    const tokens = slackUserTokens(value);
    return Response.json(tokens, { status: response.status });
  };
}
