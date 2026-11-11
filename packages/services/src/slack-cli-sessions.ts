import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { dirname } from "node:path";
import {
  slackCliSelectionSchema,
  slackSessionSchema,
} from "@patchbay/contracts";
import { exceedsJsonDepth, OperationError, tryCatch } from "@patchbay/utils";
import { z } from "zod";
import type { createConnectionService } from "./connections.js";
import type { OwnerAuthority } from "./owner.js";
import { slackWorkspaceOrigin } from "./slack-session.js";

const workspaceSchema = z.object({
  auth_type: z.literal("browser"),
  secret_backend: z.literal("file").optional(),
  workspace_id: z.string(),
  workspace_name: z.string().min(1).max(100),
  workspace_url: z.url(),
  user_id: z.string(),
  xoxc_token: z.string(),
  xoxd_token: z.string(),
});
const storeSchema = z.object({ workspaces: z.record(z.string(), z.unknown()) });
export async function readSlackCliSessions(path: string, development = false) {
  const [error, result] = await tryCatch(async () => {
    const parent = await lstat(dirname(path));
    if (
      !parent.isDirectory() ||
      parent.uid !== process.getuid?.() ||
      (parent.mode & 0o077) !== 0
    ) {
      throw unavailable();
    }
    const handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const info = await handle.stat();
      if (
        !info.isFile() ||
        info.nlink !== 1 ||
        info.uid !== process.getuid?.() ||
        (info.mode & 0o077) !== 0 ||
        info.size > 1024 * 1024
      ) {
        throw unavailable();
      }
      const buffer = Buffer.alloc(1024 * 1024 + 1);
      let bytesRead = 0;
      while (bytesRead < buffer.length) {
        const chunk = await handle.read(
          buffer,
          bytesRead,
          buffer.length - bytesRead,
          bytesRead,
        );
        if (chunk.bytesRead === 0) {
          break;
        }
        bytesRead += chunk.bytesRead;
      }
      if (bytesRead > 1024 * 1024) {
        throw unavailable();
      }
      const contents = buffer.subarray(0, bytesRead);
      const text = contents.toString("utf8");
      if (exceedsJsonDepth(text, 32)) {
        throw unavailable();
      }
      const store = storeSchema.parse(JSON.parse(text));
      const profiles = Object.entries(store.workspaces).flatMap(
        ([profile, value]) => {
          const parsed = workspaceSchema.safeParse(value);
          if (!parsed.success || profile.length > 200) {
            return [];
          }
          const workspace = parsed.data;
          const origin = slackWorkspaceOrigin(
            workspace.workspace_url,
            development,
          );
          if (!origin) {
            return [];
          }
          const session = slackSessionSchema.safeParse({
            workspaceUrl: origin,
            teamId: workspace.workspace_id,
            userId: workspace.user_id,
            xoxc: workspace.xoxc_token,
            xoxd: workspace.xoxd_token,
          });
          return session.success
            ? [
                {
                  profile,
                  name: workspace.workspace_name,
                  session: session.data,
                },
              ]
            : [];
        },
      );
      return {
        revision: createHash("sha256").update(contents).digest("hex"),
        profiles,
      };
    } finally {
      await handle.close();
    }
  });
  if (error) {
    if ("code" in error && error.code === "ENOENT") {
      return { revision: "0".repeat(64), profiles: [] };
    }
    throw unavailable();
  }
  return result;
}
export function createSlackCliService(
  connections: ReturnType<typeof createConnectionService>,
  path: string,
  development = false,
) {
  return {
    async list(authority: OwnerAuthority) {
      authority.assert();
      const store = await readSlackCliSessions(path, development);
      authority.assert();
      return {
        revision: store.revision,
        profiles: store.profiles.map(({ profile, name, session }) => {
          return {
            profile,
            name,
            workspaceUrl: session.workspaceUrl,
            teamId: session.teamId,
            userId: session.userId,
          };
        }),
      };
    },
    async connect(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = slackCliSelectionSchema.safeParse(input);
      if (
        !parsed.success ||
        (parsed.data.id === undefined) !== (parsed.data.revision === undefined)
      ) {
        throw new OperationError(
          "INPUT_INVALID",
          "Select a current SlackCLI workspace profile and Connection name.",
        );
      }
      const store = await readSlackCliSessions(path, development);
      authority.assert();
      const selected = store.profiles.find(
        (item) => item.profile === parsed.data.profile,
      );
      if (store.revision !== parsed.data.sourceRevision || !selected) {
        throw new OperationError(
          "SLACK_SELECTION_CHANGED",
          "SlackCLI profiles changed. Refresh and select the intended workspace again.",
        );
      }
      return connections.importSlackSession(authority, {
        ...selected.session,
        name: parsed.data.name,
        ...(parsed.data.id
          ? { id: parsed.data.id, revision: parsed.data.revision }
          : {}),
      });
    },
  };
}
function unavailable() {
  return new OperationError(
    "SLACK_CLI_UNAVAILABLE",
    "SlackCLI sessions must be in an owned private workspaces.json file (0600) inside a private directory (0700). Sign in with slackcli auth login-auto using its default file backend, then retry.",
  );
}
