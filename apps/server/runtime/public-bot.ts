import { createServer } from "node:http";
import { getRequestListener } from "@hono/node-server";
import type { Installation } from "@patchbay/services";
import type { readConfiguration } from "./configuration.js";
import { createConsumerResource } from "./consumer-resource.js";

type Configuration = Awaited<ReturnType<typeof readConfiguration>>;

export function createPublicBot(
  installation: Installation,
  ingress: Extract<Configuration["publicIngress"], { kind: "bot" }>,
  isReady: () => boolean,
) {
  const host = new URL(ingress.origin).host;
  const resource = createConsumerResource(
    installation,
    {
      origin: ingress.origin,
      devConsumerOAuth: false,
      activityTrustedProxies: [],
    },
    { kind: "public-bot", botId: ingress.botId },
  );
  const listener = getRequestListener(
    async (request, { incoming }) => {
      const result = await resource(
        request,
        undefined,
        incoming.socket.remoteAddress,
        incoming.url,
      );
      if (!result) {
        return new Response(null, { status: 404 });
      }
      result.headers.set("Cache-Control", "private, no-store");
      return result;
    },
    {
      errorHandler: () => {
        return new Response(null, {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        });
      },
    },
  );

  const server = createServer(
    { maxHeaderSize: 16 * 1024 },
    (request, response) => {
      // Reject alternate raw targets before constructing a URL or reading a body.
      if (request.url !== "/mcp") {
        response.writeHead(404, { "Cache-Control": "no-store" }).end();
        return;
      }
      if (hasInvalidHeaders(request.rawHeaders, host)) {
        response.writeHead(403, { "Cache-Control": "no-store" }).end();
        return;
      }
      if (!isReady()) {
        response.writeHead(503, { "Cache-Control": "no-store" }).end();
        return;
      }
      return listener(request, response);
    },
  );
  // Keep every field the parser accepts within the byte limit for the raw guard.
  server.maxHeadersCount = 0;
  return server;
}

function hasInvalidHeaders(rawHeaders: readonly string[], host: string) {
  let hosts = 0;
  let authorizations = 0;
  for (let index = 0; index < rawHeaders.length; index += 2) {
    const name = rawHeaders[index]?.toLowerCase();
    if (name === "host") {
      if (rawHeaders[index + 1] !== host) {
        return true;
      }
      hosts++;
    } else if (name === "authorization") {
      authorizations++;
    } else if (
      name === "forwarded" ||
      name === "via" ||
      name?.startsWith("x-forwarded-") ||
      name?.startsWith("x-original-") ||
      name === "x-forwarded" ||
      name === "x-real-ip" ||
      name === "x-rewrite-url"
    ) {
      return true;
    }
  }
  return hosts !== 1 || authorizations > 1;
}
