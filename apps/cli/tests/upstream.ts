import { once } from "node:events";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";

export async function upstreamFixture() {
  const calls: Array<{
    method: string;
    toolName: string | undefined;
    authorization: string | undefined;
    apiKey: string | undefined;
    cookie: string | undefined;
    arguments: unknown;
    mirroredLabel: string | undefined;
  }> = [];
  let sideEffects = 0;
  const activeInvocations = new Set<import("node:http").ServerResponse>();
  const controls: {
    mode:
      | "normal"
      | "redirect"
      | "malformed"
      | "oversize"
      | "compressed-oversize"
      | "wire-oversize"
      | "sse"
      | "sse-deep"
      | "cursor-cycle"
      | "unauthorized"
      | "forbidden"
      | "hold";
    tools?: unknown[];
    scopedTools?: Record<string, unknown[]>;
    callResult?: Record<string, unknown>;
    callMode?:
      | "unauthorized"
      | "forbidden"
      | "rate-limited"
      | "reset"
      | "rpc-error"
      | "hold"
      | "oversize"
      | "compressed-oversize"
      | "wire-oversize"
      | "sse"
      | "malformed"
      | "header-mismatch";
    heldAuthRejection?: {
      authorization: string;
      method: string;
      status: 401 | 403;
    };
    holdList?: boolean;
    holdDiscoverNumber?: number;
  } = {
    mode: "normal",
  };
  const heldResponses: Array<() => void> = [];
  const server = createServer(async (request, response) => {
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    let body = "";
    for await (const chunk of request) {
      body += chunk;
    }

    const message = JSON.parse(body);
    if (message.method === "tools/call") {
      sideEffects++;
      activeInvocations.add(response);
      response.once("close", () => activeInvocations.delete(response));
    }
    const mode =
      message.method === "tools/call" &&
      [
        "oversize",
        "compressed-oversize",
        "wire-oversize",
        "sse",
        "malformed",
      ].includes(controls.callMode ?? "")
        ? controls.callMode
        : controls.mode;
    calls.push({
      method: message.method,
      toolName: message.params?.name,
      authorization: request.headers.authorization,
      apiKey: request.headers["x-account-key"]?.toString(),
      cookie: request.headers.cookie,
      arguments: message.params?.arguments,
      mirroredLabel: request.headers["mcp-param-label"]?.toString(),
    });

    const heldAuthRejection = controls.heldAuthRejection;
    if (
      heldAuthRejection &&
      heldAuthRejection.authorization === request.headers.authorization &&
      heldAuthRejection.method === message.method
    ) {
      await new Promise<void>((resolve) => {
        heldResponses.push(resolve);
        response.once("close", resolve);
      });
      if (!response.destroyed) {
        response
          .writeHead(heldAuthRejection.status)
          .end("old-token-rejection-secret-canary");
      }
      return;
    }

    if (mode === "redirect") {
      response
        .writeHead(307, {
          Location: "/redirect-target",
        })
        .end("upstream-error-secret-canary");
      return;
    }

    if (mode === "unauthorized" || mode === "forbidden") {
      response
        .writeHead(mode === "unauthorized" ? 401 : 403, {
          "WWW-Authenticate":
            'Bearer resource_metadata="http://169.254.169.254/secret"',
        })
        .end("upstream-error-secret-canary");
      return;
    }

    if (message.method === "tools/call" && controls.callMode) {
      if (controls.callMode === "reset") {
        request.socket.destroy();
        return;
      }
      if (
        ["unauthorized", "forbidden", "rate-limited"].includes(
          controls.callMode,
        )
      ) {
        response
          .writeHead(
            controls.callMode === "unauthorized"
              ? 401
              : controls.callMode === "forbidden"
                ? 403
                : 429,
            {
              "WWW-Authenticate": "Bearer error=insufficient_scope",
              "Secret-Canary": "upstream-header-secret-canary",
            },
          )
          .end("upstream-error-secret-canary");
        return;
      }
      if (controls.callMode === "header-mismatch") {
        response.writeHead(200, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            error: { code: -32020, message: "upstream-error-secret-canary" },
          }),
        );
        return;
      }
      if (controls.callMode === "rpc-error") {
        response.writeHead(200, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            error: {
              code: -32000,
              message: "upstream-error-secret-canary",
              data: { secret: "upstream-header-secret-canary" },
            },
          }),
        );
        return;
      }
    }
    if (
      (message.method === "server/discover" &&
        calls.filter((call) => call.method === "server/discover").length ===
          controls.holdDiscoverNumber) ||
      mode === "hold" ||
      (controls.holdList && message.method === "tools/list") ||
      (controls.callMode === "hold" && message.method === "tools/call")
    ) {
      await new Promise<void>((resolve) => {
        heldResponses.push(resolve);
        response.once("close", resolve);
      });

      if (response.destroyed) {
        return;
      }
    }

    if (message.id === undefined) {
      response.writeHead(202).end();
      return;
    }
    let result: Record<string, unknown>;
    if (message.method === "server/discover") {
      result = {
        resultType: "complete",
        supportedVersions: ["2026-07-28"],
        capabilities: {
          tools: {},
        },
      };
    } else if (message.method === "initialize") {
      result = {
        protocolVersion: message.params.protocolVersion,
        serverInfo: {
          name: "Controlled Memories",
          version: "1",
        },
        capabilities: {
          tools: {},
        },
      };
    } else if (message.method === "tools/call") {
      result = controls.callResult ?? {
        resultType: "complete",
        content: [{ type: "text", text: "Selected account result" }],
      };
    } else {
      result = {
        resultType: "complete",
        ttlMs: 0,
        cacheScope: "private",
        tools: controls.scopedTools?.[
          request.headers.authorization ??
            request.headers["x-account-key"]?.toString() ??
            ""
        ] ??
          controls.tools ?? [
            {
              name: "search",
              description: "Search the selected account",
              inputSchema: {
                type: "object",
                properties: {
                  query: {
                    type: "string",
                  },
                },
                required: ["query"],
              },
            },
          ],
      };
      if (mode === "cursor-cycle") {
        result.nextCursor = "same-page";
      }

      if (mode === "sse-deep") {
        let nested: unknown = "too-deep";
        for (let depth = 0; depth < 40; depth += 1) {
          nested = [nested];
        }
        result._meta = {
          nested,
        };
      }
    }

    if (mode === "malformed") {
      response
        .writeHead(200, {
          "Content-Type": "application/json",
        })
        .end('{"upstream-error-secret-canary"');
      return;
    }

    if (mode === "oversize") {
      response.writeHead(200, {
        "Content-Type": "application/json",
      });

      for (let index = 0; index < 65; index += 1) {
        response.write(" ".repeat(65536));
      }
      response.end("upstream-error-secret-canary");
      return;
    }

    if (mode === "compressed-oversize") {
      response.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
      });
      response.end(gzipSync(" ".repeat(4 * 1024 * 1024 + 1)));
      return;
    }

    const envelope = {
      jsonrpc: "2.0",
      id: message.id,
      result,
    };
    if (mode === "wire-oversize") {
      const empty = gzipSync("");
      const header = Buffer.from(empty.subarray(0, 10));
      header[3] = 16;
      const body = Buffer.concat([
        header,
        Buffer.alloc(4 * 1024 * 1024, 97),
        Buffer.from([0]),
        empty.subarray(10),
        gzipSync(JSON.stringify(envelope)),
      ]);
      response.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
      });
      response.end(body);
      return;
    }

    if (mode === "sse" || mode === "sse-deep") {
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
      });
      response.end(
        `event: message\n${JSON.stringify(envelope, null, 2)
          .split("\n")
          .map((line) => {
            return `data: ${line}`;
          })
          .join("\n")}\n\n`,
      );
      return;
    }
    response.writeHead(200, {
      "Content-Type": "application/json",
    });
    response.end(JSON.stringify(envelope));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected TCP fixture");
  }

  return {
    calls,
    sideEffects: () => sideEffects,
    activeInvocations: () => activeInvocations.size,
    controls,
    release() {
      for (const release of heldResponses.splice(0)) {
        release();
      }
    },
    endpoint: `http://127.0.0.1:${address.port}/mcp`,
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
