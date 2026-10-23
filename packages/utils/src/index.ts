export { exceedsJsonDepth } from "./json-depth.js";

export async function tryCatch<T>(operation: () => T | Promise<T>) {
  try {
    const data = await operation();
    return [null, data] as const;
  } catch (thrown) {
    const error =
      thrown instanceof Error
        ? thrown
        : new Error("Operation failed", { cause: thrown });
    return [error, null] as const;
  }
}

const operationErrorBrand = Symbol.for("patchbay.operationError");

export class OperationError extends Error {
  readonly [operationErrorBrand] = true;
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function isOperationError(error: unknown): error is OperationError {
  return (
    error instanceof Error &&
    operationErrorBrand in error &&
    error[operationErrorBrand] === true &&
    "code" in error &&
    typeof error.code === "string"
  );
}
