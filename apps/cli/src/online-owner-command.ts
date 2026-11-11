import { parseArgs } from "node:util";
import { OperationError } from "@patchbay/utils";
import { managementClient, targetOptions } from "./management-client.js";
import { prompt, readJsonInput } from "./terminal-input.js";

export async function onlineOwnerCommand(operation: string, flags: string[]) {
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      "input-stdin": { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  const client = await managementClient(values);
  if (operation === "logout-all") {
    const result = await client.request("owner/logout-all", "POST");
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  if (operation !== "change") {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use owner change or owner logout-all with a target/profile.",
    );
  }
  const input: unknown = values["input-stdin"]
    ? await readJsonInput()
    : {
        identifier: await prompt("Replacement Owner identifier: "),
        password: await prompt(
          "Replacement password (15–128 characters, hidden): ",
          true,
        ),
        currentPassword: await prompt(
          "Current Owner password (hidden): ",
          true,
        ),
      };
  const result = await client.request("owner/change", "POST", input);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
