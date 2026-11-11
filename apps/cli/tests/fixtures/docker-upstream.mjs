import { createServer } from "node:http";

let invocations = 0;
let rejectedCredentials = 0;
let hold = false;
createServer(async (request, response) => {
  if (request.url === "/evidence") {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ invocations, rejectedCredentials }));
    return;
  }
  if (request.url === "/hold") {
    hold = true;
    response.end();
    return;
  }
  if (request.headers.authorization !== "Bearer docker-account-secret-canary") {
    rejectedCredentials++;
    response.writeHead(401).end();
    return;
  }
  let body = "";
  for await (const chunk of request) {
    body += chunk;
  }
  const message = JSON.parse(body);
  let result;
  if (message.method === "server/discover") {
    result = {
      resultType: "complete",
      supportedVersions: ["2026-07-28"],
      capabilities: { tools: {} },
    };
  } else if (message.method === "tools/call") {
    invocations++;
    if (hold) {
      return;
    }
    result = {
      resultType: "complete",
      content: [{ type: "text", text: "Docker selected account" }],
    };
  } else {
    result = {
      resultType: "complete",
      ttlMs: 0,
      cacheScope: "private",
      tools: [
        {
          name: "search",
          description: "Search selected account",
          inputSchema: {
            type: "object",
            properties: { query: { type: "string" } },
            required: ["query"],
          },
        },
      ],
    };
  }
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
}).listen(8080, "0.0.0.0");
