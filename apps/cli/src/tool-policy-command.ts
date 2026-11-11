import { parseArgs } from "node:util";
import { OperationError } from "@patchbay/utils";
import { managementClient, targetOptions } from "./management-client.js";
import { readJsonInput } from "./terminal-input.js";

export async function toolPolicyCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      "group-id": { type: "string" },
      "connection-id": { type: "string" },
      "tool-id": { type: "string" },
      "input-stdin": { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  const connectionId = values["connection-id"];
  const groupId = values["group-id"];
  const toolId = values["tool-id"];
  if (
    !connectionId ||
    !["inspect", "set", "save", "classify"].includes(operation ?? "") ||
    (operation !== "classify" && !groupId) ||
    (["set", "classify"].includes(operation ?? "") && !toolId)
  ) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use tool-policy inspect/set/save with --group-id and --connection-id; set/classify also require --tool-id. Classification applies installation-wide to this Connection/tool.",
    );
  }
  if (operation !== "inspect" && !values["input-stdin"]) {
    throw new OperationError(
      "INPUT_REQUIRED",
      "Use --input-stdin with current definitionFingerprint/observationRevision. save needs revision, mode and up to 50 changes; set also needs revision and selected/blocked; classify needs classificationRevision and classification (unknown/read-only/mutating). Inspect and refresh policy before retrying.",
    );
  }
  const client = await managementClient(values);
  const input = values["input-stdin"] ? await readJsonInput() : undefined;
  const path =
    operation === "classify"
      ? `connections/${encodeURIComponent(connectionId)}/tools/${encodeURIComponent(toolId ?? "")}/classification`
      : `access-groups/${encodeURIComponent(groupId ?? "")}/grants/${encodeURIComponent(connectionId)}/tools${operation === "set" ? `/${encodeURIComponent(toolId ?? "")}` : ""}`;
  const result = await client.request(
    path,
    operation === "inspect" ? "GET" : "PUT",
    input,
  );
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
