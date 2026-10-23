import { once } from "node:events";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";

export async function upstreamFixture() {
  const calls: Array<{
    method: string;
    authorization: string | undefined;
    apiKey: string | undefined;
    cookie: string | undefined;
  }> = [];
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
      | "hold";
    tools?: unknown[];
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
    calls.push({
      method: message.method,
      authorization: request.headers.authorization,
      apiKey: request.headers["x-account-key"]?.toString(),
      cookie: request.headers.cookie,
    });

    if (controls.mode === "redirect") {
      response
        .writeHead(307, {
          Location: "/redirect-target",
        })
        .end("upstream-error-secret-canary");
      return;
    }

    if (controls.mode === "unauthorized") {
      response
        .writeHead(401, {
          "WWW-Authenticate":
            'Bearer resource_metadata="http://169.254.169.254/secret"',
        })
        .end("upstream-error-secret-canary");
      return;
    }

    if (controls.mode === "hold") {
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
    } else {
      result = {
        resultType: "complete",
        ttlMs: 0,
        cacheScope: "private",
        tools: controls.tools ?? [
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
      if (controls.mode === "cursor-cycle") {
        result.nextCursor = "same-page";
      }

      if (controls.mode === "sse-deep") {
        let nested: unknown = "too-deep";
        for (let depth = 0; depth < 40; depth += 1) {
          nested = [nested];
        }
        result._meta = {
          nested,
        };
      }
    }

    if (controls.mode === "malformed") {
      response
        .writeHead(200, {
          "Content-Type": "application/json",
        })
        .end('{"upstream-error-secret-canary"');
      return;
    }

    if (controls.mode === "oversize") {
      response.writeHead(200, {
        "Content-Type": "application/json",
      });

      for (let index = 0; index < 65; index += 1) {
        response.write(" ".repeat(65536));
      }
      response.end("upstream-error-secret-canary");
      return;
    }

    if (controls.mode === "compressed-oversize") {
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
    if (controls.mode === "wire-oversize") {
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

    if (controls.mode === "sse" || controls.mode === "sse-deep") {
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
