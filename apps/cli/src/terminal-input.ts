import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { OperationError, tryCatch } from "@patchbay/utils";

export async function prompt(label: string, hidden = false) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new OperationError(
      "INPUT_REQUIRED",
      "This command needs an interactive terminal or its explicit stdin flag. Use --token-stdin for auth login, --password-stdin for local Owner commands, or --input-stdin for online writes.",
    );
  }
  const output = hidden
    ? new Writable({
        write(_chunk, _encoding, callback) {
          callback();
        },
      })
    : process.stdout;
  const terminal = createInterface({
    input: process.stdin,
    output,
    terminal: true,
  });
  try {
    if (hidden) {
      process.stdout.write(label);
    }
    const value = await terminal.question(hidden ? "" : label);
    if (hidden) {
      process.stdout.write("\n");
    }
    return value;
  } finally {
    terminal.close();
  }
}

export async function secretFromStdin() {
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk.toString();
    if (input.length > 1024) {
      throw new OperationError(
        "INPUT_INVALID",
        "Supply one secret of at most 1024 characters through stdin.",
      );
    }
  }
  return input.replace(/\r?\n$/, "");
}

export async function readJsonInput() {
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

  return input;
}
