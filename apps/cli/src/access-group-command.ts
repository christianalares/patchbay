import { parseArgs } from "node:util";
import { OperationError, tryCatch } from "@patchbay/utils";
import { z } from "zod";
import { managementClient, targetOptions } from "./management-client.js";
import { secretOutput } from "./secret-output.js";
import { readJsonInput } from "./terminal-input.js";

export async function accessGroupCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      "data-dir": { type: "string" },
      "input-stdin": { type: "boolean" },
      id: { type: "string" },
      "connection-id": { type: "string" },
      "authorization-id": { type: "string" },
      json: { type: "boolean" },
      output: { type: "string" },
    },
  });
  if (values["data-dir"] !== undefined) {
    throw new OperationError(
      "ONLINE_REQUIRED",
      "Start Patchbay and use an enrolled --profile, or --url with PATCHBAY_MANAGEMENT_TOKEN. Access Group management uses authenticated HTTP.",
    );
  }
  if (values["authorization-id"] && operation !== "revoke-authorization") {
    throw new OperationError(
      "COMMAND_INVALID",
      "Only access-group revoke-authorization accepts --authorization-id.",
    );
  }
  const resource = values.id
    ? `access-groups/${encodeURIComponent(values.id)}`
    : "access-groups";
  if (
    (operation === "reveal" || operation === "reset-access") &&
    values.id &&
    !values["connection-id"]
  ) {
    if (!values["input-stdin"]) {
      throw new OperationError(
        "INPUT_REQUIRED",
        "Use --input-stdin with {currentPassword} for reveal, or {currentPassword,revision,generation} for reset-access; never put passwords in arguments.",
      );
    }
    const client = await managementClient(values);
    const input = await readJsonInput();
    await secretOutput(
      {
        output: values.output,
        json: values.json,
        label: "Enrollment Password",
        ...(operation === "reset-access"
          ? {
              deliveryFailure:
                "Reset committed but secret delivery failed. Do not reset again. Use access-group reveal with current-password proof and a new private output file to recover the current Enrollment Password.",
            }
          : {}),
      },
      async () => {
        const [requestError, result] = await tryCatch(() => {
          return client.request(
            operation === "reset-access"
              ? `${resource}/access/reset`
              : `${resource}/enrollment/reveal`,
            "POST",
            input,
          );
        });
        if (requestError) {
          if (
            operation === "reset-access" &&
            (!(requestError instanceof OperationError) ||
              [
                "TARGET_UNAVAILABLE",
                "TARGET_INVALID",
                "MANAGEMENT_FAILED",
                "INTERNAL_ERROR",
              ].includes(requestError.code))
          ) {
            throw unconfirmedReset();
          }
          throw requestError;
        }
        const saved = z
          .object({
            enrollmentPassword: z
              .string()
              .regex(/^pb_enroll_[A-Za-z0-9_-]{43}$/),
          })
          .safeParse(result);
        if (!saved.success) {
          if (operation === "reset-access") {
            throw unconfirmedReset();
          }
          throw new OperationError(
            "TARGET_INVALID",
            "Target did not return an Enrollment Password. Reveal again with current-password proof.",
          );
        }
        const receipt =
          operation === "reset-access"
            ? z
                .object({
                  accessGroupId: z.literal(values.id),
                  reset: z.literal(true),
                  revision: z.int().positive(),
                  generation: z.int().positive(),
                })
                .safeParse(result)
            : {
                success: true as const,
                data: { accessGroupId: values.id, revealed: true },
              };
        if (!receipt.success) {
          throw unconfirmedReset();
        }
        return { secret: saved.data.enrollmentPassword, receipt: receipt.data };
      },
    );
    return;
  }
  if (values.output) {
    throw new OperationError(
      "COMMAND_INVALID",
      "Only access-group reveal/reset-access use --output for secret delivery.",
    );
  }
  let path = resource;
  let method: string;
  if (
    operation === "revoke-authorization" &&
    values.id &&
    values["authorization-id"] &&
    !values["connection-id"] &&
    !values["input-stdin"]
  ) {
    method = "DELETE";
    path = `${resource}/authorizations/${encodeURIComponent(values["authorization-id"])}`;
  } else if (
    operation === "authorizations" &&
    values.id &&
    !values["connection-id"]
  ) {
    method = "GET";
    path = `${resource}/authorizations`;
  } else if (operation === "list" && !values.id && !values["connection-id"]) {
    method = "GET";
  } else if (operation === "inspect" && values.id && !values["connection-id"]) {
    method = "GET";
  } else if (operation === "create" && !values.id && !values["connection-id"]) {
    method = "POST";
  } else if (operation === "rename" && values.id && !values["connection-id"]) {
    method = "PATCH";
  } else if (operation === "remove" && values.id && !values["connection-id"]) {
    method = "DELETE";
  } else if (
    (operation === "grant" || operation === "remove-grant") &&
    values.id &&
    values["connection-id"]
  ) {
    method = operation === "grant" ? "PUT" : "DELETE";
    path = `${resource}/grants/${encodeURIComponent(values["connection-id"])}`;
  } else {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use access-group create/list/inspect/rename/remove/grant/remove-grant/authorizations/revoke-authorization/reveal/reset-access. Resource operations need --id; grant/remove-grant also need --connection-id; revoke-authorization needs --authorization-id from that group's authorizations list. Run patchbay --help for JSON input examples.",
    );
  }
  if (
    method !== "GET" &&
    operation !== "revoke-authorization" &&
    !values["input-stdin"]
  ) {
    throw new OperationError(
      "INPUT_REQUIRED",
      'Use --input-stdin with JSON: create {name}, rename {name,revision}, grant {revision,mode:"all"|"selected"|"read-only"}, or remove/remove-grant {revision}. Read the current revision with access-group inspect.',
    );
  }
  const client = await managementClient(values);
  const input = values["input-stdin"] ? await readJsonInput() : undefined;
  const result = await client.request(path, method, input);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

function unconfirmedReset() {
  return new OperationError(
    "RESET_UNCONFIRMED",
    "Reset outcome is unconfirmed. Do not reset again. Use access-group reveal with current-password proof to recover the current Enrollment Password.",
  );
}
