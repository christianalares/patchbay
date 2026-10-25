import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  type UpstreamOAuthGuidance,
  upstreamOAuthGuidanceReceiptSchema,
  upstreamOAuthGuidanceStatusSchema,
} from "@patchbay/contracts";
import { openInstallation } from "@patchbay/services";
import { OperationError } from "@patchbay/utils";
import { readJsonDocument } from "./json-document.js";
import { managementClient, targetOptions } from "./management-client.js";
import { readJsonInput } from "./terminal-input.js";

export async function connectionCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      ...targetOptions,
      "data-dir": {
        type: "string",
      },
      "input-stdin": {
        type: "boolean",
      },
      document: { type: "string" },
      "saved-setup": { type: "boolean" },
      revision: { type: "string" },
      "scope-id": { type: "string" },
      id: {
        type: "string",
      },
      json: {
        type: "boolean",
      },
    },
  });

  if (
    values.url !== undefined ||
    values.profile !== undefined ||
    process.env.PATCHBAY_MANAGEMENT_TOKEN !== undefined
  ) {
    if (values["data-dir"]) {
      throw new OperationError(
        "TARGET_INVALID",
        "Choose either stopped-local --data-dir or an online target/profile.",
      );
    }
    const client = await managementClient(values);
    let input: unknown = {};
    if (values["input-stdin"]) {
      input = await readJsonInput();
    }
    if (typeof input !== "object" || input === null) {
      throw new OperationError("INPUT_INVALID", "Supply a JSON object.");
    }
    let result: unknown;
    const path = values.id
      ? `connections/${encodeURIComponent(values.id)}`
      : "connections";
    if (
      ["oauth-guidance", "oauth-prompt"].includes(operation ?? "") &&
      values.id
    ) {
      const response = await client.request(
        `${path}/oauth/guidance`,
        values["input-stdin"] ? "POST" : "GET",
        values["input-stdin"] ? input : undefined,
      );
      if (operation === "oauth-guidance") {
        result = values["input-stdin"]
          ? upstreamOAuthGuidanceReceiptSchema.parse(response)
          : upstreamOAuthGuidanceStatusSchema.parse(response);
      } else {
        let guide: UpstreamOAuthGuidance | null;
        if (values["input-stdin"]) {
          guide = upstreamOAuthGuidanceReceiptSchema.parse(response);
        } else {
          const status = upstreamOAuthGuidanceStatusSchema.parse(response);
          guide = values["saved-setup"]
            ? status.saved
            : (status.applied ?? status.saved);
        }
        if (!guide) {
          throw new OperationError(
            "UPSTREAM_OAUTH_SETUP_REQUIRED",
            "Preview non-secret app details through --input-stdin to obtain the callback before registering an app.",
          );
        }
        if (!values.json) {
          process.stdout.write(`${guide.prompt}\n`);
          return;
        }
        result = guide;
      }
    } else if (operation === "oauth-status" && values.id) {
      result = await client.request(`${path}/oauth`);
    } else if (operation === "oauth-authorize" && values.id) {
      const status = await client.request(`${path}/oauth`);
      if (
        typeof status !== "object" ||
        status === null ||
        !("authorizationPage" in status) ||
        typeof status.authorizationPage !== "string"
      ) {
        throw new OperationError(
          "TARGET_INVALID",
          "The installation did not return a canonical Owner authorization page.",
        );
      }
      result = {
        url: status.authorizationPage,
        browserOwnerSessionRequired: true,
        instruction:
          "Open this page, sign in as the Owner, then choose Authorize / reconnect. The browser session that starts authorization must complete and confirm it.",
      };
    } else if (
      ["oauth-setup", "oauth-disconnect", "oauth-cancel"].includes(
        operation ?? "",
      ) &&
      values.id
    ) {
      const action = operation?.slice(6);
      result = await client.request(`${path}/oauth/${action}`, "POST", input);
    } else if (
      operation === "import-openapi" &&
      values.id &&
      values.document &&
      values.revision
    ) {
      const document = await readJsonDocument(values.document, "openapi");
      result = await client.importOpenapi(
        `${path}/openapi?revision=${encodeURIComponent(values.revision)}`,
        document,
      );
    } else if (
      ["add-scope", "replace-scope", "remove-scope", "consolidate"].includes(
        operation ?? "",
      ) &&
      values.id
    ) {
      const action =
        operation === "consolidate"
          ? "consolidate"
          : `credential-scopes${values["scope-id"] ? `/${encodeURIComponent(values["scope-id"])}` : ""}`;
      result = await client.request(
        `${path}/${action}`,
        operation === "remove-scope"
          ? "DELETE"
          : operation === "replace-scope"
            ? "PATCH"
            : "POST",
        input,
      );
    } else if (operation === "list" && !values.id) {
      result = await client.request(path);
    } else if (operation === "inspect" && values.id) {
      result = await client.request(path);
    } else if (operation === "probe" && values.id) {
      result = await client.request(`${path}/probe`, "POST");
    } else if (operation === "remove" && values.id) {
      result = await client.request(path, "DELETE", input);
    } else if (operation === "create" && "connection" in input) {
      result = await client.request(path, "POST", input.connection);
    } else if (operation === "edit" && values.id && "connection" in input) {
      result = await client.request(path, "PATCH", input.connection);
    } else {
      throw new OperationError(
        "COMMAND_INVALID",
        "Use connection create/list/inspect/edit/probe/remove/add-scope/replace-scope/remove-scope/consolidate/import-openapi/oauth-guidance/oauth-prompt/oauth-setup/oauth-status/oauth-authorize/oauth-cancel/oauth-disconnect; writes use --input-stdin and resource operations use --id.",
      );
    }
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }

  if (operation?.startsWith("oauth-")) {
    throw new OperationError(
      "TARGET_REQUIRED",
      "Upstream OAuth management requires an online --url or --profile. Configure with oauth-setup, inspect with oauth-status, and use oauth-authorize for the Owner browser journey.",
    );
  }

  if (!values["input-stdin"]) {
    throw new OperationError(
      "INPUT_REQUIRED",
      "Supply --input-stdin with a JSON object containing password and connection.",
    );
  }

  const installation = await openInstallation(
    values["data-dir"] ?? join(homedir(), ".patchbay"),
  );
  try {
    const input = await readJsonInput();

    if (
      typeof input !== "object" ||
      input === null ||
      !("password" in input) ||
      typeof input.password !== "string"
    ) {
      throw new OperationError(
        "INPUT_INVALID",
        "Supply the current Owner password through stdin.",
      );
    }

    const authority = await installation.owner.verifyLocalPassword(
      input.password,
    );
    if (
      operation === "import-openapi" &&
      values.id &&
      values.document &&
      values.revision
    ) {
      const document = await readJsonDocument(values.document, "openapi");
      const result = await installation.connections.importOpenapi(authority, {
        id: values.id,
        revision: Number(values.revision),
        document,
      });
      process.stdout.write(`${JSON.stringify(result)}\n`);
      return;
    }

    if (
      ["add-scope", "replace-scope", "remove-scope", "consolidate"].includes(
        operation ?? "",
      ) &&
      values.id
    ) {
      const action =
        operation === "add-scope"
          ? "addScope"
          : operation === "replace-scope"
            ? "replaceScope"
            : operation === "remove-scope"
              ? "removeScope"
              : "consolidate";
      const { password: _password, ...scopeInput } = input;
      const result = await installation.connections[action](authority, {
        ...scopeInput,
        id: values.id,
        ...(values["scope-id"] ? { scopeId: values["scope-id"] } : {}),
      });
      process.stdout.write(`${JSON.stringify(result)}\n`);
      return;
    }
    if (operation === "list") {
      process.stdout.write(
        `${JSON.stringify(installation.connections.list(authority))}\n`,
      );
      return;
    }

    if (operation === "inspect" && values.id) {
      process.stdout.write(
        `${JSON.stringify(installation.connections.inspect(authority, values.id))}\n`,
      );
      return;
    }

    if (
      operation === "remove" &&
      values.id &&
      "revision" in input &&
      typeof input.revision === "number"
    ) {
      const removed = await installation.connections.remove(
        authority,
        values.id,
        input.revision,
      );
      process.stdout.write(`${JSON.stringify(removed)}\n`);
      return;
    }

    if (
      operation === "edit" &&
      values.id &&
      "connection" in input &&
      typeof input.connection === "object" &&
      input.connection !== null
    ) {
      const saved = await installation.connections.edit(authority, {
        ...input.connection,
        id: values.id,
      });
      process.stdout.write(`${JSON.stringify(saved)}\n`);
      return;
    }

    if (operation === "probe" && values.id) {
      const result = await installation.connections.probe(authority, values.id);
      process.stdout.write(`${JSON.stringify(result)}\n`);
      return;
    }

    if (operation !== "create" || !("connection" in input)) {
      throw new OperationError(
        "COMMAND_INVALID",
        "Use connection create, list, inspect, edit, probe, remove, add-scope, replace-scope, remove-scope, consolidate or import-openapi with --input-stdin. Inspect/edit/probe/remove require --id; edit/remove require the current revision.",
      );
    }

    const result = await installation.connections.create(
      authority,
      input.connection,
    );
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    await installation.close();
  }
}
