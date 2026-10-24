import { parseArgs } from "node:util";
import { OperationError } from "@patchbay/utils";
import { readJsonDocument } from "./json-document.js";
import { managementClient, targetOptions } from "./management-client.js";
import { readJsonInput } from "./terminal-input.js";

export async function catalogCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      json: { type: "boolean" },
      "input-stdin": { type: "boolean" },
      document: { type: "string" },
      id: { type: "string" },
      revision: { type: "string" },
    },
  });
  const client = await managementClient(values);
  let result: unknown;
  if (operation === "list") {
    result = await client.request("catalog");
  } else if (operation === "refresh") {
    result = await client.request("catalog/refresh", "POST");
  } else if (operation === "import" && values.document) {
    const document = await readJsonDocument(values.document, "catalog");
    const query =
      values.id && values.revision
        ? `?providerId=${encodeURIComponent(values.id)}&revision=${encodeURIComponent(values.revision)}`
        : "";
    if (!!values.id !== !!values.revision) {
      throw new OperationError(
        "INPUT_INVALID",
        "Editing requires both --id LOCAL_UUID and --revision N.",
      );
    }
    result = await client.importCatalog(
      `catalog/local/import${query}`,
      document,
    );
  } else {
    const routes: Record<string, string> = {
      "source-preview": "source/preview",
      "source-set": "source",
      "create-preview": "create/preview",
      "update-preview": "update/preview",
      "update-prepare": "update/prepare",
      "update-apply": "update/apply",
      "update-cancel": "update/cancel",
      create: "create",
      fork: "local/fork",
      withdraw: "local/withdraw",
    };
    const route = operation ? routes[operation] : undefined;
    if (!route || !values["input-stdin"]) {
      throw new OperationError(
        "COMMAND_INVALID",
        "Use catalog list/refresh or source-preview/source-set/create-preview/create/update-preview/update-prepare/update-apply/update-cancel/fork/withdraw --input-stdin; import uses --document PATH. Use an online --url or --profile.",
      );
    }
    const input = await readJsonInput();
    result = await client.request(`catalog/${route}`, "POST", input);
  }
  process.stdout.write(
    `${JSON.stringify(result, null, values.json ? undefined : 2)}\n`,
  );
}
