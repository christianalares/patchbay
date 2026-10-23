import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { openInstallation } from "@patchbay/services";
import { OperationError } from "@patchbay/utils";

const recoveryWarning =
  "Recovery revokes every Owner browser session and Management Credential. Restart the server and sign in with the replacement credentials.";

export async function ownerCommand(args: string[]) {
  const [operation, ...flags] = args;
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
        ? await passwordFromStdin()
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
      ? await passwordFromStdin()
      : await prompt("Owner password (15–128 characters): ", true);
    const result = await installation.owner.create({ identifier, password });
    process.stdout.write(
      values.json
        ? `${JSON.stringify(result)}\n`
        : "Owner created. Start Patchbay and sign in at /login.\n",
    );
  } finally {
    installation.close();
  }
}

async function prompt(label: string, hidden = false) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new OperationError(
      "INPUT_REQUIRED",
      "Unattended setup requires --identifier and --password-stdin.",
    );
  }
  const output = hidden
    ? new Writable({
        write(_chunk, _encoding, callback) {
          callback();
        },
      })
    : process.stdout;
  const terminal = createInterface({
    input: process.stdin,
    output,
    terminal: true,
  });
  try {
    if (hidden) {
      process.stdout.write(label);
    }
    const value = await terminal.question(hidden ? "" : label);
    if (hidden) {
      process.stdout.write("\n");
    }
    return value;
  } finally {
    terminal.close();
  }
}

async function passwordFromStdin() {
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk.toString();
    if (input.length > 1024) {
      throw new OperationError(
        "INPUT_INVALID",
        "Supply one password of 15–128 characters through stdin.",
      );
    }
  }
  return input.replace(/\r?\n$/, "");
}
