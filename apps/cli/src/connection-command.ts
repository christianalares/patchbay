import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openInstallation } from "@patchbay/services";
import { OperationError, tryCatch } from "@patchbay/utils";

export async function connectionCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      "data-dir": {
        type: "string",
      },
      "input-stdin": {
        type: "boolean",
      },
      id: {
        type: "string",
      },
      json: {
        type: "boolean",
      },
      url: {
        type: "string",
      },
      profile: {
        type: "string",
      },
    },
  });

  if (values.url !== undefined || values.profile !== undefined) {
    throw new OperationError(
      "LOCAL_ONLY",
      "Connection commands require the private local --data-dir and a stopped server. Online management is unavailable in this build.",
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
    process.stdin.setEncoding("utf8");
    let text = "";
    for await (const chunk of process.stdin) {
      text += chunk.toString();
      if (Buffer.byteLength(text) > 16_384) {
        throw new OperationError(
          "INPUT_INVALID",
          "Supply JSON under 16 KiB through stdin.",
        );
      }
    }

    const [parseError, input] = await tryCatch((): unknown => {
      return JSON.parse(text);
    });

    if (parseError) {
      throw new OperationError(
        "INPUT_INVALID",
        "Supply valid bounded JSON through stdin. Run patchbay --help for the input shape.",
      );
    }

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
      process.stdout.write(
        `${JSON.stringify(installation.connections.remove(authority, values.id, input.revision))}\n`,
      );
      return;
    }

    if (
      operation === "edit" &&
      values.id &&
      "connection" in input &&
      typeof input.connection === "object" &&
      input.connection !== null
    ) {
      process.stdout.write(
        `${JSON.stringify(
          installation.connections.edit(authority, {
            ...input.connection,
            id: values.id,
          }),
        )}\n`,
      );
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
        "Use connection create, list, inspect, edit, probe or remove with --input-stdin. Inspect/edit/probe/remove require --id; edit/remove require the current revision.",
      );
    }

    const result = installation.connections.create(authority, input.connection);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    installation.close();
  }
}
