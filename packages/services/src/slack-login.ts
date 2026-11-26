import { createHash, timingSafeEqual } from "node:crypto";
import {
  slackLoginApproveSchema,
  slackLoginClientSchema,
  slackLoginIdSchema,
  slackLoginSelectSchema,
  type slackLoginStatusSchema,
} from "@patchbay/contracts";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import type { BackupFence } from "./backup-fence.js";
import { connectionShortcutNameConflictCode } from "./connection-shortcut-name.js";
import type { createConnectionService } from "./connections.js";
import type { OwnerAuthority } from "./owner.js";
import { slackWorkspaceOrigin } from "./slack-session.js";

type Status = typeof slackLoginStatusSchema._output;
type Attempt = {
  status: Status;
  challenge: string;
  origin: string;
  authority: OwnerAuthority;
};
function invalid() {
  return new OperationError(
    "SLACK_LOGIN_INVALID",
    "This Slack sign-in attempt is unavailable. Start sign-in again from Patchbay.",
  );
}
function changed() {
  return new OperationError(
    "SLACK_LOGIN_CHANGED",
    "Slack sign-in changed or already completed. Check its status before starting again.",
  );
}
export function createSlackLoginService(
  connections: ReturnType<typeof createConnectionService>,
  work: BackupFence,
  development: boolean,
) {
  const attempts = new Map<string, Attempt>();
  async function active(attempt: Attempt) {
    if ((attempt.status.expiresAt ?? 0) <= Date.now()) {
      attempts.delete(attempt.status.attemptId);
      throw invalid();
    }
    const [error] = await tryCatch(() => attempt.authority.assert());
    if (error) {
      attempts.delete(attempt.status.attemptId);
      throw invalid();
    }
    return attempt;
  }
  async function owned(
    authority: OwnerAuthority,
    origin: string,
    input: unknown,
  ) {
    authority.assert();
    const parsed = slackLoginIdSchema.safeParse(input);
    const attempt = parsed.success
      ? attempts.get(parsed.data.attemptId)
      : undefined;
    if (
      !attempt ||
      !authority.updateBinding ||
      attempt.authority.updateBinding !== authority.updateBinding ||
      attempt.origin !== origin
    ) {
      throw invalid();
    }
    return active(attempt);
  }
  return {
    async approve(authority: OwnerAuthority, origin: string, input: unknown) {
      authority.assert();
      work.assertAdmission();
      const parsed = slackLoginApproveSchema.safeParse(input);
      if (
        !parsed.success ||
        !authority.updateBinding ||
        (parsed.data.id === undefined) !== (parsed.data.revision === undefined)
      ) {
        throw invalid();
      }
      for (const [id, attempt] of attempts) {
        if (
          (attempt.status.expiresAt ?? 0) <= Date.now() ||
          (await tryCatch(() => attempt.authority.assert()))[0]
        ) {
          attempts.delete(id);
        }
      }
      const previous = attempts.get(parsed.data.attemptId);
      if (previous) {
        if (previous.challenge !== parsed.data.challenge) {
          throw invalid();
        }
        const existing = await owned(authority, origin, {
          attemptId: parsed.data.attemptId,
        });
        return existing.status;
      }
      if (attempts.size >= 8) {
        const terminal = [...attempts].find(([, attempt]) =>
          ["connected", "failed", "cancelled"].includes(attempt.status.state),
        );
        if (terminal) {
          attempts.delete(terminal[0]);
        }
      }
      if (attempts.size >= 8) {
        throw new OperationError(
          "SLACK_LOGIN_BUSY",
          "Finish or cancel an existing Slack sign-in before starting another.",
        );
      }
      if (parsed.data.id) {
        const saved = connections.inspect(authority, parsed.data.id);
        if (
          saved.revision !== parsed.data.revision ||
          saved.adapter !== "slack-browser"
        ) {
          throw changed();
        }
      }
      const status: Status = {
        attemptId: parsed.data.attemptId,
        state: "signing-in",
        expiresAt: Date.now() + 600_000,
        name: parsed.data.name,
        profiles: [],
        ...(parsed.data.id
          ? { id: parsed.data.id, revision: parsed.data.revision }
          : {}),
      };
      attempts.set(status.attemptId, {
        status,
        challenge: parsed.data.challenge,
        origin,
        authority,
      });
      return status;
    },
    async status(authority: OwnerAuthority, origin: string, input: unknown) {
      authority.assert();
      const parsed = slackLoginIdSchema.safeParse(input);
      if (parsed.success && !attempts.has(parsed.data.attemptId)) {
        return {
          attemptId: parsed.data.attemptId,
          state: "pending" as const,
          profiles: [],
        };
      }
      const attempt = await owned(authority, origin, input);
      return attempt.status;
    },
    async select(authority: OwnerAuthority, origin: string, input: unknown) {
      const parsed = slackLoginSelectSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid();
      }
      const attempt = await owned(authority, origin, {
        attemptId: parsed.data.attemptId,
      });
      const status = attempt.status;
      if (
        status.state !== "select-workspace" ||
        status.sourceRevision !== parsed.data.sourceRevision ||
        !status.profiles.some(
          (profile) => profile.profile === parsed.data.profile,
        ) ||
        parsed.data.id !== status.id ||
        parsed.data.revision !== status.revision
      ) {
        throw changed();
      }
      const { attemptId: _attemptId, ...selection } = parsed.data;
      connections.checkShortcutName(authority, selection.name, selection.id);
      status.selection = selection;
      status.state = "selected";
      return status;
    },
    async cancel(authority: OwnerAuthority, origin: string, input: unknown) {
      const attempt = await owned(authority, origin, input);
      if (
        attempt.status.state === "completing" ||
        attempt.status.state === "connected"
      ) {
        throw changed();
      }
      attempt.status.state = "cancelled";
      attempt.status.profiles = [];
      delete attempt.status.selection;
      return attempt.status;
    },
    async client(origin: string, input: unknown) {
      const parsed = slackLoginClientSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid();
      }
      const attempt = attempts.get(parsed.data.attemptId);
      if (!attempt) {
        if (parsed.data.action === "poll") {
          return {
            attemptId: parsed.data.attemptId,
            state: "pending" as const,
            profiles: [],
          };
        }
        throw invalid();
      }
      const digest = createHash("sha256")
        .update(parsed.data.proof)
        .digest("base64url");
      if (
        attempt.origin !== origin ||
        !timingSafeEqual(Buffer.from(digest), Buffer.from(attempt.challenge))
      ) {
        throw new OperationError(
          "FORBIDDEN",
          "Slack login proof does not match this attempt.",
        );
      }
      await active(attempt);
      const status = attempt.status;
      if (parsed.data.action === "poll") {
        return status;
      }
      if (parsed.data.action === "fail") {
        if (["failed", "cancelled"].includes(status.state)) {
          return status;
        }
        if (["completing", "connected"].includes(status.state)) {
          throw changed();
        }
        status.state = "failed";
        status.profiles = [];
        delete status.selection;
        return status;
      }
      if (parsed.data.action === "profiles") {
        if (
          status.state !== "signing-in" ||
          new Set(parsed.data.profiles.map((profile) => profile.profile))
            .size !== parsed.data.profiles.length ||
          parsed.data.profiles.some(
            (profile) =>
              slackWorkspaceOrigin(profile.workspaceUrl, development) !==
              profile.workspaceUrl,
          )
        ) {
          throw changed();
        }
        status.profiles = parsed.data.profiles;
        status.sourceRevision = parsed.data.sourceRevision;
        status.state = "select-workspace";
        return status;
      }
      const selection = status.selection;
      const selected = status.profiles.find(
        (profile) => profile.profile === selection?.profile,
      );
      if (
        status.state !== "selected" ||
        !selection ||
        !selected ||
        selected.workspaceUrl !== parsed.data.session.workspaceUrl ||
        selected.teamId !== parsed.data.session.teamId ||
        selected.userId !== parsed.data.session.userId
      ) {
        throw changed();
      }
      const session = parsed.data.session;
      status.state = "completing";
      const authority = {
        ...attempt.authority,
        assert() {
          if (
            attempts.get(status.attemptId) !== attempt ||
            (status.expiresAt ?? 0) <= Date.now() ||
            status.state !== "completing"
          ) {
            throw invalid();
          }
          attempt.authority.assert();
        },
      };
      const [error, saved] = await tryCatch(() =>
        connections.importSlackSession(authority, {
          ...session,
          name: selection.name,
          ...(status.id ? { id: status.id, revision: status.revision } : {}),
        }),
      );
      if (error) {
        status.state = "failed";
        status.profiles = [];
        delete status.selection;
        if (
          isOperationError(error) &&
          error.code === connectionShortcutNameConflictCode
        ) {
          throw error;
        }
        throw new OperationError(
          "SLACK_LOGIN_FAILED",
          "Slack could not be connected. Sign in again and check the selected workspace and user.",
        );
      }
      status.state = "connected";
      status.connectionId = saved.id;
      status.profiles = [];
      delete status.selection;
      return status;
    },
    stop() {
      attempts.clear();
    },
  };
}
