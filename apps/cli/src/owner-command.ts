import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openInstallation } from "@patchbay/services";
import { OperationError } from "@patchbay/utils";
import { onlineOwnerCommand } from "./online-owner-command.js";
import { prompt, secretFromStdin } from "./terminal-input.js";

const recoveryWarning =
  "Recovery revokes every Owner browser session and Management Credential. Restart the server and sign in with the replacement credentials.";

export async function ownerCommand(args: string[]) {
  const [operation, ...flags] = args;
  if (operation === "change" || operation === "logout-all") {
    await onlineOwnerCommand(operation, flags);
    return;
  }
  const { values } = parseArgs({
    args: flags,
    options: {
      "data-dir": { type: "string" },
      identifier: { type: "string" },
      "password-stdin": { type: "boolean" },
      output: { type: "string" },
      json: { type: "boolean" },
      yes: { type: "boolean" },
      url: { type: "string" },
      profile: { type: "string" },
      "cli-dir": { type: "string" },
    },
  });
  if (values.url !== undefined || values.profile !== undefined) {
    throw new OperationError(
      "LOCAL_ONLY",
      "Owner setup, bootstrap and recovery require private local --data-dir access with the server stopped. --url and remote profiles are not supported.",
    );
  }
  if (!["setup", "bootstrap", "recover"].includes(operation ?? "")) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use owner setup, owner bootstrap, or owner recover. Run patchbay --help for options.",
    );
  }
  if (
    operation === "bootstrap" &&
    (values.identifier || values["password-stdin"])
  ) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Bootstrap accepts --data-dir and a new private --output file; no password or identifier.",
    );
  }
  if (operation !== "bootstrap" && values.output) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Owner setup/recover accept no output file. Use --password-stdin for unattended input.",
    );
  }
  if (operation !== "recover" && values.yes) {
    throw new OperationError(
      "COMMAND_INVALID",
      "--yes is only supported for owner recover.",
    );
  }
  if (
    operation === "recover" &&
    (!process.stdin.isTTY || !process.stdout.isTTY || values.json) &&
    (!values.yes || !values["password-stdin"])
  ) {
    throw new OperationError(
      "INPUT_REQUIRED",
      "Unattended recovery requires --yes and --password-stdin. Recovery revokes every Owner browser session and Management Credential.",
    );
  }
  if (
    operation === "bootstrap" &&
    !values.output &&
    (!process.stdout.isTTY || values.json)
  ) {
    throw new OperationError(
      "SECRET_OUTPUT_REQUIRED",
      "Choose a new private --output PATH file for the setup code. Ordinary JSON never includes secrets.",
    );
  }
  const installation = await openInstallation(
    values["data-dir"] ?? join(homedir(), ".patchbay"),
  );
  try {
    if (installation.operatorSetup) {
      throw new OperationError(
        "INSTALLATION_MODE",
        "This is a collaborative installation. Use operator setup for first-time access.",
      );
    }
    if (operation === "bootstrap") {
      // Open the destination before replacing a valid code, so an existing file is harmless.
      const file = values.output
        ? await open(values.output, "wx", 0o600)
        : undefined;
      try {
        const result = installation.owner.issueBootstrap();
        if (file) {
          await file.writeFile(`${result.code}\n`);
          await file.sync();
        } else {
          process.stdout.write(
            `Private setup code (shown once): ${result.code}\n`,
          );
        }
        const metadata = { setup: "required", expiresAt: result.expiresAt };
        process.stdout.write(
          values.json
            ? `${JSON.stringify(metadata)}\n`
            : `Start Patchbay, then open its configured origin at /setup. The private code expires at ${result.expiresAt}.\n`,
        );
      } finally {
        await file?.close();
      }
      return;
    }
    if (operation === "recover") {
      const existingIdentifier = installation.owner.recoveryIdentifier();
      if (!values.json) {
        process.stderr.write(`${recoveryWarning}\n`);
      }
      if (!values.yes) {
        const answer = await prompt(
          "Recover Owner access and revoke all Owner access? [y/N]: ",
        );
        if (answer.trim().toLowerCase() !== "y") {
          throw new OperationError(
            "RECOVERY_CANCELLED",
            "Recovery cancelled. Previous Owner credentials remain in place.",
          );
        }
      }
      let identifier = values.identifier ?? existingIdentifier;
      if (values.identifier === undefined && !values["password-stdin"]) {
        const enteredIdentifier = await prompt(
          `Replacement Owner identifier [${existingIdentifier}]: `,
        );
        identifier = enteredIdentifier || existingIdentifier;
      }
      const password = values["password-stdin"]
        ? await secretFromStdin()
        : await prompt("New Owner password (15–128 characters): ", true);
      const result = await installation.owner.recover({ identifier, password });
      process.stdout.write(
        values.json
          ? `${JSON.stringify({ ...result, warning: recoveryWarning })}\n`
          : "Owner access recovered. Start Patchbay and sign in at /login. Enroll replacement CLI credentials when needed.\n",
      );
      return;
    }
    const identifier =
      values.identifier ?? (await prompt("Owner identifier: "));
    const password = values["password-stdin"]
      ? await secretFromStdin()
      : await prompt("Owner password (15–128 characters): ", true);
    const result = await installation.owner.create({ identifier, password });
    process.stdout.write(
      values.json
        ? `${JSON.stringify(result)}\n`
        : "Owner created. Start Patchbay and sign in at /login.\n",
    );
  } finally {
    await installation.close();
  }
}
