import { parseArgs } from "node:util";
import { managementCredentialSummarySchema } from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { z } from "zod";
import { managementClient, targetOptions } from "./management-client.js";
import { secretOutput } from "./secret-output.js";
import { prompt, readJsonInput } from "./terminal-input.js";

export async function credentialCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      "input-stdin": { type: "boolean" },
      output: { type: "string" },
      json: { type: "boolean" },
      id: { type: "string" },
    },
  });
  if (!["create", "list", "revoke"].includes(operation ?? "")) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use credential create/list/revoke with an enrolled profile. Create requires current-password proof; revoke requires --id.",
    );
  }
  if (operation !== "create" && values.output) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Only credential create writes a one-time private --output file.",
    );
  }
  if (
    operation === "create" &&
    !values.output &&
    (!process.stdout.isTTY || values.json)
  ) {
    throw new OperationError(
      "SECRET_OUTPUT_REQUIRED",
      "Choose a new private --output PATH file for the one-time credential. Ordinary JSON excludes secrets.",
    );
  }
  const client = await managementClient(values);
  if (operation === "list") {
    const result = await client.request("credentials");
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  if (operation === "revoke") {
    if (!values.id || !/^[a-f0-9]{32}$/.test(values.id)) {
      throw new OperationError(
        "INPUT_INVALID",
        "Choose the credential ID from credential list using --id.",
      );
    }
    const result = await client.request(
      `credentials/${values.id}/revoke`,
      "POST",
    );
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  const input: unknown = values["input-stdin"]
    ? await readJsonInput()
    : await interactiveCredentialInput();
  await secretOutput(
    {
      output: values.output,
      json: values.json,
      label: "Management Credential (shown once)",
    },
    async () => {
      const result = await client.request("credentials", "POST", input);
      const parsed = z
        .object({
          credential: managementCredentialSummarySchema,
          token: z
            .string()
            .regex(/^pb_manage_[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/),
        })
        .safeParse(result);
      if (!parsed.success) {
        throw new OperationError(
          "TARGET_INVALID",
          "Target did not return a valid credential receipt. Check Settings → CLI access before retrying issuance.",
        );
      }
      return { secret: parsed.data.token, receipt: parsed.data.credential };
    },
  );
}

async function interactiveCredentialInput() {
  const label = await prompt("Credential name: ");
  const enteredDays = await prompt("Expiry in days [30]: ");
  const password = await prompt("Current Owner password (hidden): ", true);
  return { label, days: Number(enteredDays || "30"), password };
}
