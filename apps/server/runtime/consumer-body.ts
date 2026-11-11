import type { IncomingMessage } from "node:http";
import { parse } from "node:querystring";
import { OperationError } from "@patchbay/utils";

/** Read a bounded body before entering the installation mutation queue. */
export async function consumerBody(request: IncomingMessage) {
  const contentType = request.headers["content-type"]
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();
  const chunks: Buffer[] = [];
  const body = await new Promise<Buffer>((resolve, reject) => {
    let size = 0;
    const timer = setTimeout(
      () =>
        finish(
          new OperationError(
            "CONSUMER_BODY_TIMEOUT",
            "Read the request body within five seconds.",
          ),
        ),
      5000,
    );
    const data = (chunk: Buffer) => {
      size += chunk.length;
      if (size > 16_384) {
        finish(
          new OperationError(
            "CONSUMER_BODY_TOO_LARGE",
            "Use a request body under 16 KiB.",
          ),
        );
        return;
      }
      chunks.push(chunk);
    };
    const end = () => finish();
    const aborted = () =>
      finish(
        new OperationError(
          "CONSUMER_BODY_INVALID",
          "The request body was interrupted.",
        ),
      );
    function finish(error?: Error) {
      clearTimeout(timer);
      request.off("data", data);
      request.off("end", end);
      request.off("aborted", aborted);
      request.off("error", finish);
      if (error) {
        request.pause();
        reject(error);
      } else {
        resolve(Buffer.concat(chunks));
      }
    }
    request.on("data", data);
    request.once("end", end);
    request.once("aborted", aborted);
    request.once("error", finish);
  });
  if (contentType === "application/json") {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(body),
    ) as unknown;
  }
  if (contentType === "application/x-www-form-urlencoded") {
    return parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  }
  throw new OperationError(
    "CONSUMER_BODY_INVALID",
    "Use the endpoint's required JSON or form content type.",
  );
}
