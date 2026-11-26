import { parseArgs } from "node:util";
import { openInstallation } from "@patchbay/services";
import { OperationError, tryCatch } from "@patchbay/utils";
import {
  openPrivateOutput,
  writeOutput,
  writePrivateFile,
} from "./secret-output.js";

export async function operatorCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      "data-dir": { type: "string" },
      output: { type: "string" },
      "public-signup": { type: "string" },
      json: { type: "boolean" },
    },
  });
  const directory = values["data-dir"];
  const publicSignup = values["public-signup"];
  if (
    !directory?.trim() ||
    (operation !== "setup" && operation !== "signup") ||
    (operation === "setup" && publicSignup !== undefined) ||
    (operation === "signup" &&
      (values.output !== undefined ||
        (publicSignup !== "on" && publicSignup !== "off")))
  ) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Stop Patchbay and use operator setup --data-dir PATH [--output PRIVATE_FILE] or operator signup --data-dir PATH --public-signup on|off.",
    );
  }
  if (
    operation === "setup" &&
    !values.output &&
    (!process.stdout.isTTY || values.json)
  ) {
    throw new OperationError(
      "SECRET_OUTPUT_REQUIRED",
      "Choose a new private --output PATH file for the setup code. Ordinary JSON never includes secrets.",
    );
  }

  const installation = await openInstallation(directory, {
    collaborative: operation === "setup" ? "initialize" : "existing",
  });
  try {
    if (!installation.operatorSetup) {
      throw new OperationError(
        "INSTALLATION_MODE",
        "Select a collaborative installation data directory.",
      );
    }

    if (operation === "signup") {
      const settings = installation.operatorSetup.configurePublicSignup(
        publicSignup === "on",
      );
      process.stdout.write(
        values.json
          ? `${JSON.stringify(settings)}\n`
          : `Public signup is ${publicSignup}. Start Patchbay to apply the setting.\n`,
      );
      return;
    }

    const result = await installation.operatorSetup.issue(async (code) => {
      const [error] = await tryCatch(async () => {
        const file = await openPrivateOutput(values.output);
        try {
          if (file) {
            await writePrivateFile(file, code);
          } else {
            await writeOutput(`Private setup code (shown once): ${code}\n`);
          }
        } finally {
          await file?.close();
        }
      });
      if (error) {
        throw new OperationError(
          "SETUP_OUTPUT_FAILED",
          "The private setup code could not be delivered. The previous setup proof was preserved. Retry with a new private output file.",
        );
      }
    });

    const metadata = {
      mode: "collaborative",
      setup: "required",
      expiresAt: result.expiresAt,
    };
    process.stdout.write(
      values.json
        ? `${JSON.stringify(metadata)}\n`
        : `Start Patchbay, then open /setup on its configured origin. The private code expires at ${result.expiresAt}.\n`,
    );
  } finally {
    await installation.close();
  }
}
