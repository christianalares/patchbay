export class RequestResultError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function unwrapRequestResult<T>(
  result:
    | { ok: true; data: T }
    | { ok: false; error: { code: string; message: string } },
) {
  if (!result.ok) {
    throw new RequestResultError(result.error.code, result.error.message);
  }
  return result.data;
}
