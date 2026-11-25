import type { ConnectionSettings } from "@patchbay/contracts";
import { slackSessionSchema } from "@patchbay/contracts";
import {
  exceedsJsonDepth,
  isOperationError,
  OperationError,
  tryCatch,
} from "@patchbay/utils";
import { z } from "zod";
import { prepareTools } from "./tool-preparation.js";
import { createTargetFetch, targetDenied } from "./upstream-target.js";

const identifier = {
  type: "string",
  pattern: "^[A-Z][A-Z0-9]+$",
  maxLength: 100,
};
const timestamp = {
  type: "string",
  pattern: "^[0-9]{10,}\\.[0-9]{6}$",
  maxLength: 30,
};
const cursor = { type: "string", maxLength: 2000 };
const limit = { type: "integer", minimum: 1, maximum: 100 };
const requestDefaults: Record<string, Record<string, string>> = {
  "conversations.list": {
    types: "public_channel,private_channel,im,mpim",
    limit: "100",
  },
};
function tool(
  name: string,
  method: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  readOnly: boolean,
) {
  return {
    method,
    definition: {
      name,
      description,
      inputSchema: {
        type: "object",
        properties,
        required,
        additionalProperties: false,
      },
      annotations: { readOnlyHint: readOnly },
      _meta: {
        "patchbay/slack-operation": {
          method,
          transport: "workspace-form-post-v1",
          defaults: requestDefaults[method] ?? {},
        },
      },
    },
  };
}
const tools = [
  tool(
    "slack_list_channels",
    "conversations.list",
    "List Slack channels and conversations visible to the connected user. Pagination is explicit.",
    {
      types: {
        type: "string",
        enum: [
          "public_channel",
          "private_channel",
          "im",
          "mpim",
          "public_channel,private_channel",
          "public_channel,private_channel,im,mpim",
        ],
      },
      cursor,
      limit,
    },
    [],
    true,
  ),
  tool(
    "slack_channel_history",
    "conversations.history",
    "Read messages in a Slack channel or conversation accessible to the connected user. Does not mark messages read.",
    {
      channel: identifier,
      cursor,
      limit,
      oldest: timestamp,
      latest: timestamp,
    },
    ["channel"],
    true,
  ),
  tool(
    "slack_thread_replies",
    "conversations.replies",
    "Read a Slack thread accessible to the connected user. Does not mark messages read.",
    { channel: identifier, ts: timestamp, cursor, limit },
    ["channel", "ts"],
    true,
  ),
  tool(
    "slack_search_messages",
    "search.messages",
    "Search messages visible to the connected Slack user. Use Slack search syntax such as in:general or from:me.",
    {
      query: { type: "string", minLength: 1, maxLength: 4000 },
      count: limit,
      page: { type: "integer", minimum: 1, maximum: 100 },
    },
    ["query"],
    true,
  ),
  tool(
    "slack_user_info",
    "users.info",
    "Read a Slack user's profile in the connected workspace.",
    { user: identifier },
    ["user"],
    true,
  ),
  tool(
    "slack_send_message",
    "chat.postMessage",
    "Send a Slack message as the connected user, optionally as a thread reply. This changes Slack. Never repeat after an uncertain result without checking Slack.",
    {
      channel: identifier,
      text: { type: "string", minLength: 1, maxLength: 40000 },
      thread_ts: timestamp,
    },
    ["channel", "text"],
    false,
  ),
  tool(
    "slack_add_reaction",
    "reactions.add",
    "Add an emoji reaction as the connected Slack user.",
    {
      channel: identifier,
      timestamp,
      name: { type: "string", pattern: "^[a-zA-Z0-9_+:-]{1,100}$" },
    },
    ["channel", "timestamp", "name"],
    false,
  ),
  tool(
    "slack_remove_reaction",
    "reactions.remove",
    "Remove the connected Slack user's emoji reaction.",
    {
      channel: identifier,
      timestamp,
      name: { type: "string", pattern: "^[a-zA-Z0-9_+:-]{1,100}$" },
    },
    ["channel", "timestamp", "name"],
    false,
  ),
];
const identitySchema = z.object({
  ok: z.literal(true),
  team_id: z.string(),
  user_id: z.string(),
});
type Session = z.infer<typeof slackSessionSchema>;

export function slackWorkspaceOrigin(endpoint: string, allowLoopback = false) {
  if (!URL.canParse(endpoint)) {
    return null;
  }
  const url = new URL(endpoint);
  const fixture =
    allowLoopback &&
    url.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (!fixture &&
      (url.protocol !== "https:" ||
        url.port ||
        url.hostname === "app.slack.com" ||
        !/^[a-z0-9-]+(?:\.enterprise)?\.slack\.com$/.test(url.hostname)))
  ) {
    return null;
  }
  return url.origin;
}
export function validateSlackWorkspace(
  settings: ConnectionSettings,
  development = false,
) {
  const origin = slackWorkspaceOrigin(
    settings.endpoint,
    development &&
      settings.network === "internal" &&
      settings.allowPlaintextCredentials,
  );
  if (
    !origin ||
    settings.adapter !== "slack-browser" ||
    settings.credential.type !== "slack-session"
  ) {
    throw targetDenied();
  }
  return origin;
}

export async function parseSlackSession(
  settings: ConnectionSettings,
  secret: string | null,
  development = false,
) {
  const origin = validateSlackWorkspace(settings, development);
  if (!secret || secret.length > 4096 || exceedsJsonDepth(secret, 4)) {
    throw new OperationError(
      "CREDENTIAL_REQUIRED",
      "Import a valid Slack browser session for this exact workspace.",
    );
  }
  const [error, parsed] = await tryCatch(() =>
    slackSessionSchema.parse(JSON.parse(secret)),
  );
  if (error || !parsed || parsed.workspaceUrl !== origin) {
    throw new OperationError(
      "CREDENTIAL_REQUIRED",
      "Import a valid Slack browser session for this exact workspace. Reconnect through SlackCLI; never paste your Slack password here.",
    );
  }
  return parsed;
}

async function request(
  settings: ConnectionSettings,
  session: Session,
  method: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
  assertCurrent: () => void,
  handoff?: (start: () => Promise<Response>) => Promise<Response>,
) {
  const url = new URL(`/api/${method}`, session.workspaceUrl);
  const body = new URLSearchParams({
    ...requestDefaults[method],
    token: session.xoxc,
  });
  for (const [name, value] of Object.entries(args)) {
    body.set(name, String(value));
  }
  const fetch = createTargetFetch(settings, signal, assertCurrent, handoff, {
    url,
    responseProfile: "openapi",
  });
  const [error, response] = await tryCatch(() => {
    return fetch(url, {
      method: "POST",
      headers: {
        Cookie: `d=${encodeURIComponent(session.xoxd)}`,
        Origin: "https://app.slack.com",
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "Patchbay/0.1.0 (Slack browser session)",
      },
      body: body.toString(),
      signal,
    });
  });
  if (error) {
    throw isOperationError(error)
      ? error
      : new OperationError(
          "UPSTREAM_UNAVAILABLE",
          "Slack could not complete the request. Check Slack before explicitly retrying a write.",
        );
  }
  const text = await response.text();
  if (
    response.headers
      .get("content-type")
      ?.split(";")[0]
      ?.trim()
      .toLowerCase() !== "application/json" ||
    exceedsJsonDepth(text, 32)
  ) {
    throw invalid();
  }
  const [parseError, result] = await tryCatch((): unknown => JSON.parse(text));
  if (
    parseError ||
    typeof result !== "object" ||
    result === null ||
    Array.isArray(result) ||
    !("ok" in result) ||
    typeof result.ok !== "boolean"
  ) {
    throw invalid();
  }
  if (!result.ok) {
    const code =
      "error" in result && typeof result.error === "string" ? result.error : "";
    if (
      [
        "invalid_auth",
        "not_authed",
        "token_revoked",
        "token_expired",
        "account_inactive",
        "session_expired",
        "team_access_not_granted",
      ].includes(code)
    ) {
      throw new OperationError(
        "CONNECTION_REAUTH_REQUIRED",
        "The Slack browser session is no longer valid for this workspace. Sign in with SlackCLI and explicitly reconnect this Connection.",
      );
    }
    throw new OperationError(
      code === "ratelimited" ? "UPSTREAM_RATE_LIMITED" : "SLACK_REQUEST_FAILED",
      "Slack declined the request. Check channel access and arguments before explicitly retrying.",
    );
  }
  // Only the provider's response is returned; request credentials never become tool output.
  return z
    .record(z.string(), z.unknown())
    .parse(
      JSON.parse(
        JSON.stringify(result)
          .replaceAll(encodeURIComponent(session.xoxc), "[redacted]")
          .replaceAll(encodeURIComponent(session.xoxd), "[redacted]")
          .replaceAll(session.xoxc, "[redacted]")
          .replaceAll(session.xoxd, "[redacted]"),
      ),
    );
}
export async function verifySlackSession(
  settings: ConnectionSettings,
  secret: string | null,
  signal: AbortSignal,
  assertCurrent: () => void,
  development = false,
) {
  const session = await parseSlackSession(settings, secret, development);
  const result = await request(
    settings,
    session,
    "auth.test",
    {},
    signal,
    assertCurrent,
  );
  const identity = identitySchema.safeParse(result);
  if (
    !identity.success ||
    identity.data.team_id !== session.teamId ||
    identity.data.user_id !== session.userId
  ) {
    throw new OperationError(
      "SLACK_IDENTITY_MISMATCH",
      "Slack did not verify the selected workspace and user. Select the intended SlackCLI profile and reconnect explicitly.",
    );
  }
}
export async function discoverSlackTools(
  settings: ConnectionSettings,
  secret: string | null,
  targetRevision: number,
  signal: AbortSignal,
  assertCurrent: () => void,
  development = false,
) {
  await verifySlackSession(
    settings,
    secret,
    signal,
    assertCurrent,
    development,
  );
  return prepareTools(
    tools.map((entry) => entry.definition),
    targetRevision,
    signal,
    null,
    undefined,
    "slack-browser",
  );
}
export async function invokeSlackTool(
  settings: ConnectionSettings,
  secret: string | null,
  definition: { name: string },
  args: Record<string, unknown>,
  signal: AbortSignal,
  _deadline: number,
  _discoveryDeadline: number,
  assertPrepared: () => void,
  handoff: (start: () => Promise<Response>) => Promise<Response>,
  development = false,
) {
  const selected = tools.find(
    (entry) => entry.definition.name === definition.name,
  );
  if (!selected) {
    throw invalid();
  }
  const session = await parseSlackSession(settings, secret, development);
  const result = await request(
    settings,
    session,
    selected.method,
    args,
    signal,
    assertPrepared,
    handoff,
  );
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result) }],
    structuredContent: result,
  };
}
function invalid() {
  return new OperationError(
    "UPSTREAM_INVALID_RESULT",
    "Slack did not return a supported complete response.",
  );
}
