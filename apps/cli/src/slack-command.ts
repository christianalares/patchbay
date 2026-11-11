import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { readSlackCliSessions } from "@patchbay/services";
import { OperationError } from "@patchbay/utils";
import { managementClient, targetOptions } from "./management-client.js";
import { slackConnect } from "./slack-connect.js";
import { installSlackHelper } from "./slack-helper.js";
import { runSlackLogin } from "./slack-login-process.js";

export async function slackCommand(args: string[]) {
  const [operation, ...flags] = args;
  if (operation === "connect") {
    return slackConnect(flags);
  }
  if (operation === "install-helper") {
    return installSlackHelper(flags);
  }
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      workspace: { type: "string" },
      name: { type: "string" },
      "slackcli-file": { type: "string" },
      executable: { type: "string" },
      id: { type: "string" },
      revision: { type: "string" },
      json: { type: "boolean" },
    },
  });
  if (!["login", "profiles", "import"].includes(operation ?? "")) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use slack login/profiles/import. Import requires an explicit --workspace profile and an online Owner target/profile.",
    );
  }
  if (operation === "login") {
    await runSlackLogin(
      values.executable ? { executable: values.executable } : {},
    );
  }
  const store = await readSlackCliSessions(
    values["slackcli-file"] ??
      join(homedir(), ".config", "slackcli", "workspaces.json"),
  );
  if (operation !== "import") {
    const profiles = store.profiles.map(({ profile, name, session }) => {
      return {
        profile,
        name,
        workspaceUrl: session.workspaceUrl,
        teamId: session.teamId,
        userId: session.userId,
      };
    });
    process.stdout.write(`${JSON.stringify({ profiles })}\n`);
    return;
  }
  const selected = store.profiles.find(
    (entry) => entry.profile === values.workspace,
  );
  if (!selected) {
    throw new OperationError(
      "SLACK_PROFILE_REQUIRED",
      "Choose the exact profile from slack profiles using --workspace. No default or fallback profile is imported.",
    );
  }
  if ((values.id === undefined) !== (values.revision === undefined)) {
    throw new OperationError(
      "INPUT_INVALID",
      "Reconnect requires both --id and the current --revision.",
    );
  }
  const client = await managementClient(values);
  const result = await client.request("connections/slack-session", "POST", {
    ...selected.session,
    name: values.name ?? selected.name,
    ...(values.id ? { id: values.id, revision: Number(values.revision) } : {}),
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
