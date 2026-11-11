import type { Installation } from "@patchbay/services";
import { OperationError, tryCatch } from "@patchbay/utils";
import { Hono } from "hono";
import type { OwnerAdapter } from "./owner-adapter.js";

export function createUpstreamOAuthAdapter(
  installation: Installation,
  owner: OwnerAdapter,
  dev: boolean,
) {
  const app = new Hono();
  const lifecycle = installation.upstreamOAuth;
  app.get("/api/management/v1/upstream/oauth/apps/slack", async (c) => {
    const { authority } = await owner.authorizeManagement(c.req.raw.headers);
    return c.json(lifecycle.appRegistration(authority));
  });
  app.put("/api/management/v1/upstream/oauth/apps/slack", async (c) => {
    const { authority } = await owner.authorizeManagement(
      c.req.raw.headers,
      true,
    );
    const input = await jsonInput(c.req.raw);
    const registration = await lifecycle.saveAppRegistration(authority, input);
    return c.json(registration);
  });
  app.get("/api/upstream/oauth/callback/:binding", (c) => {
    owner.assertRequestHost(c.req.raw.headers);
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    return c.html(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Complete upstream authorization</title><body><h1>Upstream authorization</h1><p id="status">Completing authorization…</p><a href="/connections">Return to Connections</a><script>const query=location.search;history.replaceState(null,'',location.pathname);const status=document.getElementById('status');if(query.length>8192){status.textContent='Authorization failed. Start again from Connections.';}else{fetch(location.pathname+'/complete',{method:'POST',headers:{'Content-Type':'application/json','X-Patchbay-Request':'1'},body:JSON.stringify({query})}).then(async r=>{if(!r.ok)throw new Error();const p=await r.json();location.replace('/connections?upstreamAttempt='+encodeURIComponent(p.attemptId)+'&connection='+encodeURIComponent(p.connectionId)+(p.catalogUpdateId?'&catalogUpdate='+encodeURIComponent(p.catalogUpdateId):''));}).catch(()=>{status.textContent='Authorization could not be completed. Return to Connections and start again. Previous working credentials remain in place.';});}</script></body></html>`,
    );
  });
  app.post("/api/upstream/oauth/callback/:binding/complete", async (c) => {
    const authority = await owner.authorizeUpstream(c.req.raw.headers);
    const origin = owner.requestOrigin(c.req.raw.headers);
    const input = await jsonInput(c.req.raw);
    const result = await lifecycle.complete(
      authority,
      c.req.param("binding"),
      flowBindings(c.req.header("cookie") ?? ""),
      origin,
      dev,
      input,
    );
    return c.json(result);
  });
  app.get(
    "/api/management/v1/connections/:id/oauth/attempts/:attemptId",
    async (c) => {
      const authority = await owner.authorizeUpstream(c.req.raw.headers, false);
      return c.json(
        lifecycle.preview(
          authority,
          c.req.param("id"),
          c.req.param("attemptId"),
          flowBindings(c.req.header("cookie") ?? ""),
        ),
      );
    },
  );
  app.get("/api/management/v1/connections/:id/oauth/guidance", async (c) => {
    const { authority } = await owner.authorizeManagement(c.req.raw.headers);
    const origin = owner.requestOrigin(c.req.raw.headers);
    return c.json(lifecycle.guidance(authority, c.req.param("id"), origin));
  });
  app.get("/api/management/v1/connections/:id/oauth", async (c) => {
    const { authority } = await owner.authorizeManagement(c.req.raw.headers);
    const origin = owner.requestOrigin(c.req.raw.headers);
    return c.json(lifecycle.status(authority, c.req.param("id"), origin));
  });
  app.post("/api/management/v1/connections/:id/oauth/:operation", async (c) => {
    const origin = owner.requestOrigin(c.req.raw.headers);
    const input = await jsonInput(c.req.raw);
    const data = {
      ...(typeof input === "object" && input !== null ? input : {}),
      id: c.req.param("id"),
    };
    const operation = c.req.param("operation");
    if (["start", "confirm"].includes(operation)) {
      const authority = await owner.authorizeUpstream(c.req.raw.headers);
      if (operation === "start") {
        const result = await lifecycle.start(authority, origin, dev, data);
        c.header(
          "Set-Cookie",
          `${flowCookiePrefix}${result.receipt.attemptId}=${result.flowProof}; HttpOnly; SameSite=Lax; Path=/api/; Max-Age=600${origin.startsWith("https:") ? "; Secure" : ""}`,
        );
        return c.json(result.receipt);
      }
      const result = await lifecycle.confirm(
        authority,
        flowBindings(c.req.header("cookie") ?? ""),
        data,
      );
      return c.json(result);
    }
    const { authority } = await owner.authorizeManagement(
      c.req.raw.headers,
      true,
    );
    if (operation === "guidance") {
      const result = await lifecycle.previewGuidance(
        authority,
        origin,
        dev,
        data,
      );
      return c.json(result);
    }
    if (operation === "setup") {
      const result = await lifecycle.configure(authority, origin, dev, data);
      return c.json(result);
    }
    if (operation === "cancel") {
      const result = await lifecycle.cancel(authority, data);
      return c.json(result);
    }
    if (operation === "disconnect") {
      const result = await lifecycle.disconnect(authority, data);
      return c.json(result);
    }
    throw new OperationError(
      "INPUT_INVALID",
      "Choose a supported upstream OAuth operation.",
    );
  });
  return app;
}
async function jsonInput(request: Request) {
  const [error, input] = await tryCatch((): Promise<unknown> => {
    return request.json();
  });
  if (error) {
    throw new OperationError("INPUT_INVALID", "Submit a valid JSON object.");
  }
  return input;
}

const flowCookiePrefix = "patchbay-upstream-";
export function flowBindings(header: string) {
  const bindings = new Map<string, string[]>();
  for (const entry of header.split(";")) {
    const delimiter = entry.indexOf("=");
    const name = entry.slice(0, delimiter).trim();
    if (delimiter < 0 || !name.startsWith(flowCookiePrefix)) {
      continue;
    }
    const attemptId = name.slice(flowCookiePrefix.length);
    const values = bindings.get(attemptId) ?? [];
    values.push(entry.slice(delimiter + 1).trim());
    bindings.set(attemptId, values);
  }
  return bindings;
}
