import { z } from "zod";
import {
  oauthFetch,
  oauthInput,
  type preparedSetupSchema,
  tokenSchema,
} from "./upstream-oauth-profile.js";

const bearerTokenSchema = tokenSchema.omit({ issuer: true });
const slackUserTokenSchema = bearerTokenSchema.extend({
  token_type: z.literal("user"),
});
const slackId = z.string().regex(/^[A-Z][A-Z0-9]{1,63}$/);
const slackTeamSchema = z.object({ id: slackId });
type ProviderIdentity = { subject?: string; resource?: string };

const slackResponseSchema = z.looseObject({
  ok: z.literal(true),
  authed_user: z.record(z.string(), z.unknown()).optional(),
});

function slackUserTokens(
  value: unknown,
  allowRfc: boolean,
  recordIdentity?: (identity: ProviderIdentity) => void,
) {
  const response = slackResponseSchema.parse(value);
  // The RFC profile explicitly trusts a pinned user-only OAuth endpoint. Bearer
  // describes transport, not identity; mixed bot/user responses still need an
  // explicit nested user token and must never select the top-level bot token.
  const rfcUser =
    allowRfc &&
    typeof response.token_type === "string" &&
    /^Bearer$/i.test(response.token_type) &&
    response.authed_user === undefined &&
    response.bot_user_id === undefined;
  const topLevel = response.token_type === "user" || rfcUser;
  const tokens = rfcUser
    ? bearerTokenSchema.parse(response)
    : slackUserTokenSchema.parse(topLevel ? response : response.authed_user);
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
  const subject = slackId.safeParse(
    response.authed_user?.id ?? (topLevel ? response.user_id : undefined),
  );
  const team = slackTeamSchema.safeParse(response.team);
  recordIdentity?.({
    ...(subject.success ? { subject: subject.data } : {}),
    ...(team.success ? { resource: team.data.id } : {}),
  });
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
  recordIdentity?: (identity: ProviderIdentity) => void,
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
    const profile = prepared.setup.tokenResponseProfile;
    if (
      !response.ok ||
      (profile !== "slack-user" && profile !== "slack-user-rfc")
    ) {
      return response;
    }
    const value: unknown = await response.json();
    const tokens = slackUserTokens(
      value,
      profile === "slack-user-rfc",
      recordIdentity,
    );
    return Response.json(tokens, { status: response.status });
  };
}
