import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import {
  slackLoginApproveSchema,
  slackLoginStatusSchema,
} from "@patchbay/contracts";
import { readSlackCliSessions } from "@patchbay/services";
import { OperationError, tryCatch } from "@patchbay/utils";
import { readSlackHelper } from "./slack-helper.js";
import { runSlackLogin } from "./slack-login-process.js";
import { boundedJson, slackInstallation, slackTarget } from "./slack-target.js";

export async function slackConnect(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      url: { type: "string" },
      "handoff-url": { type: "string" },
      executable: { type: "string" },
      browser: { type: "string" },
      "slackcli-file": { type: "string" },
      "no-browser": { type: "boolean" },
      id: { type: "string" },
      json: { type: "boolean" },
    },
  });
  let target = values.url;
  let executable = values.executable;
  let browser = values.browser;
  let connectionId = values.id;
  let pinnedInstallation: string | undefined;
  if (values["handoff-url"]) {
    if (Object.keys(values).some((key) => key !== "handoff-url")) {
      throw new OperationError(
        "INPUT_INVALID",
        "A helper handoff cannot override local configuration.",
      );
    }
    const link = new URL(values["handoff-url"]);
    const config = await readSlackHelper();
    if (
      link.protocol !== "patchbay-slack:" ||
      link.hostname !== "connect" ||
      link.port ||
      link.pathname ||
      link.username ||
      link.password ||
      link.hash ||
      [...link.searchParams.keys()].some(
        (key) => !["origin", "id"].includes(key),
      ) ||
      link.searchParams.getAll("origin").length !== 1 ||
      link.searchParams.getAll("id").length > 1 ||
      slackTarget(link.searchParams.get("origin") ?? "") !== config.origin
    ) {
      throw new OperationError(
        "TARGET_INVALID",
        "The Slack helper is not configured for this Patchbay installation.",
      );
    }
    target = config.origin;
    pinnedInstallation = config.installationId;
    executable = config.executable;
    browser = config.browser;
    connectionId = link.searchParams.get("id") ?? undefined;
  }
  if (!target) {
    throw new OperationError(
      "INPUT_INVALID",
      "Use slack connect --url HTTPS_PATCHBAY_ORIGIN.",
    );
  }
  const origin = slackTarget(target);
  if (connectionId) {
    slackLoginApproveSchema.shape.id.parse(connectionId);
  }
  const installation = await slackInstallation(origin);
  if (
    pinnedInstallation &&
    pinnedInstallation !== installation.installationId
  ) {
    throw new OperationError(
      "TARGET_MISMATCH",
      "Patchbay installation identity changed. Install the local helper again for the intended installation.",
    );
  }
  const attemptId = randomUUID();
  const proof = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(proof).digest("base64url");
  const authorizationUrl = new URL("/connections/slack-login", origin);
  authorizationUrl.searchParams.set("attemptId", attemptId);
  authorizationUrl.searchParams.set("challenge", challenge);
  if (connectionId) {
    authorizationUrl.searchParams.set("id", connectionId);
  }
  const abort = new AbortController();
  const interrupt = () => abort.abort();
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  const deadline = setTimeout(interrupt, 900_000);
  deadline.unref();
  async function request(input: object, cleanup = false) {
    const current = await slackInstallation(origin);
    if (current.installationId !== installation.installationId) {
      throw new OperationError(
        "TARGET_MISMATCH",
        "Patchbay installation identity changed; no Slack session was sent.",
      );
    }
    const response = await fetch(`${origin}/api/slack-login/client`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, attemptId, proof }),
      signal: cleanup
        ? AbortSignal.timeout(5000)
        : AbortSignal.any([abort.signal, AbortSignal.timeout(40_000)]),
    });
    const body = await boundedJson(response);
    return slackLoginStatusSchema.parse(body);
  }
  process.stdout.write(
    `${JSON.stringify({ authorizationUrl: authorizationUrl.href })}\n`,
  );
  if (!values["no-browser"]) {
    const opener =
      process.platform === "darwin"
        ? "open"
        : process.platform === "win32"
          ? "explorer.exe"
          : "xdg-open";
    const child = spawn(opener, [authorizationUrl.href], {
      stdio: "ignore",
      shell: false,
    });
    child.on("error", () => {});
    child.unref();
  }
  let completed = false;
  let launched = false;
  let uploaded = false;
  try {
    while (!abort.signal.aborted) {
      const status = await request({ action: "poll" });
      if (status.state === "pending" && launched) {
        throw new OperationError(
          "SLACK_LOGIN_FAILED",
          "The Slack setup attempt is no longer available. Check Connections in Patchbay before starting again.",
        );
      }
      if (status.state === "connected") {
        completed = true;
        process.stdout.write(
          `${JSON.stringify({ connected: true, connectionId: status.connectionId })}\n`,
        );
        return;
      }
      if (["failed", "cancelled"].includes(status.state)) {
        throw new OperationError(
          "SLACK_LOGIN_FAILED",
          "Slack sign-in was cancelled or failed. Start again from Patchbay.",
        );
      }
      if (status.state === "signing-in" && !launched) {
        launched = true;
        const loginAbort = new AbortController();
        let settled = false;
        const login = tryCatch(() =>
          runSlackLogin({
            ...(executable ? { executable } : {}),
            ...(browser ? { browser } : {}),
            signal: AbortSignal.any([abort.signal, loginAbort.signal]),
            quiet: true,
          }),
        ).then((result) => {
          settled = true;
          return result;
        });
        try {
          while (!settled) {
            await delay(750, undefined, { signal: abort.signal });
            const waiting = await request({ action: "poll" });
            if (waiting.state !== "signing-in") {
              throw new OperationError(
                "SLACK_LOGIN_FAILED",
                "Slack sign-in was cancelled or expired. Start again from Patchbay.",
              );
            }
          }
          const [loginError] = await login;
          if (loginError) {
            throw loginError;
          }
        } finally {
          loginAbort.abort();
          await login;
        }
        const store = await readSlackCliSessions(
          values["slackcli-file"] ??
            join(homedir(), ".config", "slackcli", "workspaces.json"),
          new URL(origin).protocol === "http:",
        );
        await request({
          action: "profiles",
          sourceRevision: store.revision,
          profiles: store.profiles.map(({ profile, name, session }) => {
            return {
              profile,
              name,
              workspaceUrl: session.workspaceUrl,
              teamId: session.teamId,
              userId: session.userId,
            };
          }),
        });
      }
      if (status.state === "selected" && status.selection && !uploaded) {
        const store = await readSlackCliSessions(
          values["slackcli-file"] ??
            join(homedir(), ".config", "slackcli", "workspaces.json"),
          new URL(origin).protocol === "http:",
        );
        const selected = store.profiles.find(
          (profile) => profile.profile === status.selection?.profile,
        );
        if (!selected || store.revision !== status.selection.sourceRevision) {
          throw new OperationError(
            "SLACK_SELECTION_CHANGED",
            "Slack profiles changed during setup. Start again and choose the intended workspace.",
          );
        }
        uploaded = true;
        const [error] = await tryCatch(() =>
          request({ action: "complete", session: selected.session }),
        );
        if (error) {
          // Observe an ambiguous completion once; never repeat the upload.
          const observed = await request({ action: "poll" });
          if (
            observed.state !== "connected" &&
            observed.state !== "completing"
          ) {
            throw error;
          }
        }
      }
      await delay(750, undefined, { signal: abort.signal });
    }
    throw new OperationError(
      "SLACK_LOGIN_FAILED",
      "Slack sign-in timed out or was interrupted. Start again from Patchbay.",
    );
  } finally {
    if (!completed) {
      await tryCatch(() => request({ action: "fail" }, true));
    }
    clearTimeout(deadline);
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}
