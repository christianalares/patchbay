import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { getRequestListener, type HttpBindings } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Installation } from "@patchbay/services";
import { tryCatch } from "@patchbay/utils";
import { Hono } from "hono";
import type { readConfiguration } from "./configuration.js";
import { createConsumerAdapter } from "./consumer-adapter.js";
import { isConsumerIssuerMetadata } from "./consumer-resource.js";
import { createOwnerAdapter } from "./owner-adapter.js";

export function createPublicConsumer(
  installation: Installation,
  config: Awaited<ReturnType<typeof readConfiguration>>,
) {
  const ingress = config.publicIngress;
  if (ingress?.kind !== "access-group") {
    return undefined;
  }
  const publicConfig = {
    ...config,
    origin: ingress.origin,
    devConsumerOAuth: false,
  };
  const ownerAuth = createOwnerAdapter(installation, ingress.origin);
  const service = installation.consumer.protocol(
    `${ingress.origin}/oauth`,
    ingress.accessGroupId,
  );
  const consumer = createConsumerAdapter(
    installation,
    publicConfig,
    ownerAuth,
    {
      service,
      cookieSuffix: `_public_${createHash("sha256").update(ingress.origin).digest("hex").slice(0, 16)}`,
    },
  );
  const app = new Hono<{ Bindings: HttpBindings }>();
  app.onError(() => {
    return new Response(null, { status: 403 });
  });
  app.use(async (c) => {
    const response = await consumer.fetch(
      c.req.raw,
      c.env.incoming.rawHeaders,
      c.env.incoming.socket.remoteAddress,
    );
    if (response) {
      return response;
    }
    return new Response(null, { status: 404 });
  });
  const assets = new Hono();
  for (const name of ["consumer.js", "consumer.css"]) {
    assets.get(
      `/assets/${name}`,
      serveStatic({
        path: fileURLToPath(
          new URL(`../client/assets/${name}`, import.meta.url),
        ),
      }),
    );
  }
  const listener = getRequestListener(app.fetch);
  const assetListener = getRequestListener(assets.fetch);
  const allowed = (path: string) => {
    return (
      path === `/mcp/${ingress.accessGroupId}` ||
      path ===
        `/.well-known/oauth-protected-resource/mcp/${ingress.accessGroupId}` ||
      isConsumerIssuerMetadata(path) ||
      /^\/oauth\/(?:authorize|token|register|revoke|jwks|session\/end\/confirm)$/.test(
        path,
      ) ||
      /^\/oauth\/authorize\/[A-Za-z0-9_-]+$/.test(path) ||
      /^\/oauth\/interaction\/[A-Za-z0-9_-]+(?:\/(?:enroll|approve|cancel|forget))?$/.test(
        path,
      ) ||
      path === "/assets/consumer.js" ||
      path === "/assets/consumer.css"
    );
  };
  return createServer(async (request, response) => {
    const path = request.url?.split("?")[0] ?? "";
    // Match the raw target before URL normalization, decoding, or app routing.
    if (!allowed(path)) {
      response.writeHead(404, { "Cache-Control": "no-store" }).end();
      return;
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (typeof value === "string") {
        headers.set(name, value);
      }
    }
    const [hostError] = await tryCatch(() => {
      ownerAuth.assertCanonicalHost(headers, request.rawHeaders);
    });
    if (hostError) {
      response.writeHead(403, { "Cache-Control": "no-store" }).end();
      return;
    }
    if (path.startsWith("/assets/")) {
      response.setHeader("Cache-Control", "no-store");
      await assetListener(request, response);
      return;
    }
    const [error] = await tryCatch(async () => {
      const handled = await consumer.node(request, response);
      if (!handled) {
        await listener(request, response);
      }
    });
    if (error && !response.headersSent) {
      response.writeHead(503, { "Cache-Control": "no-store" }).end();
    }
  });
}
