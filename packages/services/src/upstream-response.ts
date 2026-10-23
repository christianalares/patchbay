import type { IncomingMessage } from "node:http";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";

export type DiscoveryBudget = {
  wireBytes: number;
  decodedBytes: number;
};

export function readUpstreamResponse(
  incoming: IncomingMessage,
  budget: DiscoveryBudget,
) {
  return new Promise<Response>((resolve, reject) => {
    const status = incoming.statusCode ?? 500;
    if (status >= 300) {
      incoming.destroy();
      if (status < 400) {
        reject(
          new OperationError(
            "UPSTREAM_REDIRECT",
            "The endpoint redirects. Save the final approved endpoint explicitly; redirects are never followed.",
          ),
        );
      } else if (status === 401 || status === 403) {
        reject(
          new OperationError(
            "CONNECTION_REAUTH_REQUIRED",
            "The upstream rejected this Connection's credentials. Replace the saved credential and probe again.",
          ),
        );
      } else {
        reject(
          new OperationError(
            status === 429 ? "UPSTREAM_RATE_LIMITED" : "UPSTREAM_UNAVAILABLE",
            "The upstream could not complete discovery. Check its availability and retry explicitly.",
          ),
        );
      }
      return;
    }

    const encoding = incoming.headers["content-encoding"]?.toLowerCase();
    const decompressor =
      encoding === "gzip"
        ? createGunzip()
        : encoding === "deflate"
          ? createInflate()
          : encoding === "br"
            ? createBrotliDecompress()
            : null;
    if (encoding && !decompressor && encoding !== "identity") {
      incoming.destroy();
      reject(invalid("The upstream uses an unsupported encoding."));
      return;
    }

    const fail = (error: Error) => {
      reject(error);
      incoming.destroy();
      decompressor?.destroy();
    };
    incoming.on("error", reject);
    incoming.on("aborted", () => {
      return reject(
        invalid(
          "The upstream response was interrupted. Probe again explicitly.",
        ),
      );
    });
    incoming.on("data", (chunk: Buffer) => {
      budget.wireBytes += chunk.length;
      if (budget.wireBytes > 4 * 1024 * 1024) {
        fail(tooLarge());
      }
    });

    const stream = decompressor ? incoming.pipe(decompressor) : incoming;
    const chunks: Buffer[] = [];
    stream.on("error", () => {
      return fail(invalid("The upstream response encoding is invalid."));
    });
    stream.on("data", (chunk: Buffer) => {
      budget.decodedBytes += chunk.length;
      if (budget.decodedBytes > 4 * 1024 * 1024) {
        fail(tooLarge());
      } else {
        chunks.push(chunk);
      }
    });
    stream.on("end", async () => {
      const [error, response] = await tryCatch(() => {
        const body = new TextDecoder("utf-8", {
          fatal: true,
        }).decode(Buffer.concat(chunks));
        assertResponseDepth(body, incoming.headers["content-type"]);
        const headers = new Headers();
        for (const name of [
          "content-type",
          "mcp-session-id",
          "mcp-protocol-version",
        ]) {
          const value = incoming.headers[name];
          if (typeof value === "string") {
            headers.set(name, value);
          }
        }

        return new Response(status === 204 || status === 202 ? null : body, {
          status,
          headers,
        });
      });

      if (error) {
        reject(
          isOperationError(error)
            ? error
            : invalid(
                "The upstream response is not valid UTF-8 or supported MCP data.",
              ),
        );
        return;
      }
      resolve(response);
    });
  });
}

function tooLarge() {
  return new OperationError(
    "UPSTREAM_TOO_LARGE",
    "Discovery exceeds the cumulative 4 MiB wire or decoded limit. Reduce the upstream tool inventory.",
  );
}

function invalid(message: string) {
  return new OperationError("UPSTREAM_INVALID_RESULT", message);
}

function assertResponseDepth(body: string, contentType: string | undefined) {
  if (contentType?.toLowerCase().includes("text/event-stream")) {
    let eventData: string[] = [];
    for (const line of body.split(/\r\n|\r|\n/)) {
      if (line === "") {
        assertJsonDepth(eventData.join("\n"));
        eventData = [];
      } else if (line.startsWith("data:")) {
        eventData.push(line.slice(5).replace(/^ /, ""));
      }
    }
    assertJsonDepth(eventData.join("\n"));
  } else {
    assertJsonDepth(body);
  }
}

function assertJsonDepth(text: string) {
  if (!text.trim()) {
    return;
  }
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (const char of text) {
    if (quoted) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        quoted = false;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === "{" || char === "[") {
      depth += 1;
      if (depth > 32) {
        throw invalid(
          "The upstream response exceeds the supported nesting depth.",
        );
      }
    } else if (char === "}" || char === "]") {
      depth -= 1;
    }
  }
  inspectProtocol(JSON.parse(text));
}

function inspectProtocol(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid("Unsupported upstream protocol message.");
  }
  if ("method" in value && "id" in value) {
    throw invalid("The upstream requested an unsupported interaction.");
  }
  if (
    "result" in value &&
    typeof value.result === "object" &&
    value.result !== null
  ) {
    const result = value.result;
    if (
      ("resultType" in result && result.resultType !== "complete") ||
      ["task", "inputRequests", "inputRequired", "inputResponses"].some((key) =>
        Object.hasOwn(result, key),
      )
    ) {
      throw invalid(
        "The upstream returned unsupported task or interaction control.",
      );
    }
    if (
      "_meta" in result &&
      typeof result._meta === "object" &&
      result._meta !== null &&
      Object.keys(result._meta).some((key) =>
        /task|input.required|elicitation/i.test(key),
      )
    ) {
      throw invalid("The upstream returned unsupported control metadata.");
    }
  }
}
