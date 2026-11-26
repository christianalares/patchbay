import { type FileHandle, open, unlink } from "node:fs/promises";
import { OperationError, tryCatch } from "@patchbay/utils";

export function openPrivateOutput(path: string | undefined) {
  return path ? open(path, "wx", 0o600) : undefined;
}

export async function writePrivateFile(file: FileHandle, value: string) {
  await file.writeFile(`${value}\n`);
  await file.sync();
}

export async function secretOutput<T>(
  options: {
    output: string | undefined;
    json: boolean | undefined;
    label: string;
    deliveryFailure?: string;
  },
  issue: () => Promise<{ secret: string; receipt: T }>,
) {
  if (!options.output && (!process.stdout.isTTY || options.json)) {
    throw new OperationError(
      "SECRET_OUTPUT_REQUIRED",
      "Choose a new private --output PATH file. Ordinary JSON excludes secrets.",
    );
  }
  const [error, file] = await tryCatch(() => openPrivateOutput(options.output));
  if (error) {
    throw new OperationError(
      "OUTPUT_UNAVAILABLE",
      "Choose a new private output file. An existing path is never replaced.",
    );
  }
  let written = false;
  let issued = false;
  const [operationError] = await tryCatch(async () => {
    const result = await issue();
    issued = true;
    if (file) {
      await writePrivateFile(file, result.secret);
    } else {
      await writeOutput(`${options.label}: ${result.secret}\n`);
    }
    written = true;
    await writeOutput(`${JSON.stringify(result.receipt)}\n`);
  });
  const [closeError] = await tryCatch(() => file?.close());
  const [cleanupError] = await tryCatch(async () => {
    if (!written && file && options.output) {
      await unlink(options.output);
    }
  });
  const failure = operationError ?? closeError ?? cleanupError;
  if (failure) {
    throw issued && options.deliveryFailure
      ? new OperationError("RESET_OUTPUT_UNCONFIRMED", options.deliveryFailure)
      : failure;
  }
}

export async function writeOutput(value: string) {
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    process.stdout.once("error", onError);
    process.stdout.write(value, (error) => {
      if (error) {
        reject(error);
      } else {
        process.stdout.removeListener("error", onError);
        resolve();
      }
    });
  });
}
