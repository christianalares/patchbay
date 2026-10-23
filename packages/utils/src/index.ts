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

export class OperationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
