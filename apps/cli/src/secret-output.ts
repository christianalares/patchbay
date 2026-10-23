import { open, unlink } from "node:fs/promises";
import { OperationError, tryCatch } from "@patchbay/utils";

export async function secretOutput<T>(
  options: {
    output: string | undefined;
    json: boolean | undefined;
    label: string;
  },
  issue: () => Promise<{ secret: string; receipt: T }>,
) {
  if (!options.output && (!process.stdout.isTTY || options.json)) {
    throw new OperationError(
      "SECRET_OUTPUT_REQUIRED",
      "Choose a new private --output PATH file. Ordinary JSON excludes secrets.",
    );
  }
  const [error, file] = await tryCatch(async () =>
    options.output ? open(options.output, "wx", 0o600) : undefined,
  );
  if (error) {
    throw new OperationError(
      "OUTPUT_UNAVAILABLE",
      "Choose a new private output file. An existing path is never replaced.",
    );
  }
  let written = false;
  try {
    const result = await issue();
    if (file) {
      await file.writeFile(`${result.secret}\n`);
      await file.sync();
    } else {
      process.stdout.write(`${options.label}: ${result.secret}\n`);
    }
    written = true;
    process.stdout.write(`${JSON.stringify(result.receipt)}\n`);
  } finally {
    await file?.close();
    if (!written && file && options.output) {
      await unlink(options.output);
    }
  }
}
