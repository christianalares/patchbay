import { parseArgs } from "node:util";
import { OperationError } from "@patchbay/utils";
import { z } from "zod";
import { managementClient, targetOptions } from "./management-client.js";
import { secretOutput } from "./secret-output.js";
import { readJsonInput } from "./terminal-input.js";

export async function oauthClientCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      id: { type: "string" },
      "input-stdin": { type: "boolean" },
      output: { type: "string" },
      json: { type: "boolean" },
    },
  });
  const client = await managementClient(values);
  if (operation === "list" && !values.output && !values.id) {
    const result = await client.request("oauth-clients");
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  if (operation === "remove" && values.id && !values.output) {
    const result = await client.request(
      `oauth-clients/${encodeURIComponent(values.id)}`,
      "DELETE",
    );
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  if (operation !== "register" || !values["input-stdin"] || values.id) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use oauth-client list/register/remove. Register requires --input-stdin with OAuth client metadata. Remove requires --id from the list.",
    );
  }
  const rawInput = await readJsonInput();
  const input = z.record(z.string(), z.unknown()).parse(rawInput);
  if (input.token_endpoint_auth_method === "none") {
    if (values.output) {
      throw new OperationError(
        "COMMAND_INVALID",
        "Public clients have no secret. Their registration receipt is ordinary JSON; omit --output.",
      );
    }
    const result = await client.request("oauth-clients", "POST", input);
    const receipt = z
      .object({
        client_id: z.string(),
        client_secret: z.undefined().optional(),
      })
      .safeParse(result);
    if (!receipt.success) {
      throw new OperationError(
        "TARGET_INVALID",
        "Target did not return a public client receipt without a secret.",
      );
    }
    process.stdout.write(
      `${JSON.stringify({ clientId: receipt.data.client_id, registered: true })}\n`,
    );
    return;
  }
  await secretOutput(
    {
      output: values.output,
      json: values.json,
      label: "Confidential OAuth client",
    },
    async () => {
      const result = await client.request("oauth-clients", "POST", input);
      const registration = z
        .object({ client_id: z.string(), client_secret: z.string() })
        .safeParse(result);
      if (!registration.success) {
        throw new OperationError(
          "TARGET_INVALID",
          "No valid confidential client receipt was returned. List registrations before retrying.",
        );
      }
      return {
        secret: JSON.stringify(registration.data),
        receipt: { clientId: registration.data.client_id, registered: true },
      };
    },
  );
}
