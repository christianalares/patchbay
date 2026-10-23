import { parseArgs } from "node:util";
import { OperationError } from "@patchbay/utils";
import {
  enrollProfile,
  logoutProfile,
  targetOptions,
} from "./management-client.js";
import { passwordFromStdin, prompt } from "./terminal-input.js";

export async function authCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      "token-stdin": { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  if (operation === "logout") {
    const result = await logoutProfile(values);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  if (operation !== "login") {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use auth login --url URL --profile NAME [--token-stdin], or auth logout --profile NAME.",
    );
  }
  const token = values["token-stdin"]
    ? await passwordFromStdin()
    : await prompt("Management Credential (hidden): ", true);
  const result = await enrollProfile(values, token);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
