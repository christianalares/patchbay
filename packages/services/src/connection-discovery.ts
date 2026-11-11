import type { ConnectionSettings } from "@patchbay/contracts";
import { discoverRemoteTools } from "./remote-mcp.js";
import { discoverSlackTools } from "./slack-session.js";

export function discoverConnectionTools(
  settings: ConnectionSettings,
  secret: string | null,
  targetRevision: number,
  signal: AbortSignal,
  assertCurrent: () => void,
  development = false,
) {
  return settings.adapter === "slack-browser"
    ? discoverSlackTools(
        settings,
        secret,
        targetRevision,
        signal,
        assertCurrent,
        development,
      )
    : discoverRemoteTools(
        settings,
        secret,
        targetRevision,
        signal,
        assertCurrent,
      );
}
