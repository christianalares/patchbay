import type { HttpBindings } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { githubAuthorizationSchema } from "@patchbay/contracts";
import type { Installation } from "@patchbay/services";
import { OperationError, tryCatch } from "@patchbay/utils";
import { Hono } from "hono";
import { parse, serialize } from "hono/utils/cookie";
import type { CollaborativeConfiguration } from "./configuration.js";

export function createCollaborativeAdapter(
  installation: Installation,
  config: CollaborativeConfiguration,
) {
  const origin = new URL(config.origin);
  const secure = origin.protocol === "https:";
  const identity = installation.authenticateCollaborative(config);
  const cookieName = secure
    ? "__Host-patchbay-operator-setup"
    : "patchbay-operator-setup";
  const cookieOptions = {
    httpOnly: true,
    sameSite: "Lax",
    secure,
    path: "/",
  } as const;
  const app = new Hono<{ Bindings: HttpBindings }>();

  function browser(headers: Headers) {
    return parse(headers.get("cookie") ?? "", cookieName)[cookieName];
  }

  function assertMutation(headers: Headers) {
    if (
      headers.has("authorization") ||
      headers.get("origin") !== origin.origin ||
      headers.get("sec-fetch-site") === "cross-site" ||
      headers.get("x-patchbay-request") !== "1" ||
      headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
        "application/json"
    ) {
      throw new OperationError(
        "FORBIDDEN",
        "Submit this request from the configured dashboard origin.",
      );
    }
  }

  function authHeaders(headers: Headers) {
    const sanitized = new Headers();
    for (const name of ["cookie", "origin", "user-agent"]) {
      const value = headers.get(name);
      if (value !== null) {
        sanitized.set(name, value);
      }
    }
    return sanitized;
  }

  function cookies(response: Response) {
    const headers = new Headers();
    for (const value of response.headers.getSetCookie()) {
      headers.append("Set-Cookie", value);
    }
    return headers;
  }

  async function authorization(response: Response, setupBrowser?: string) {
    if (!response.ok) {
      throw new OperationError(
        "AUTH_UNAVAILABLE",
        "GitHub sign-in could not be started. Try again.",
      );
    }

    const body: unknown = await response.json();
    const redirect = githubAuthorizationSchema.parse(body);
    const headers = cookies(response);
    if (setupBrowser) {
      headers.append(
        "Set-Cookie",
        serialize(cookieName, setupBrowser, { ...cookieOptions, maxAge: 900 }),
      );
    }
    return Response.json(redirect, { headers });
  }

  async function mutationInput(request: Request) {
    assertMutation(request.headers);
    const [error, input] = await tryCatch(
      (): Promise<unknown> => request.json(),
    );
    if (error) {
      throw new OperationError("INPUT_INVALID", "Submit a JSON object.");
    }
    return input;
  }

  app.post("/api/identity/setup", async (c) => {
    const input = await mutationInput(c.req.raw);
    const peer = getConnInfo(c).remote.address ?? "unknown";
    const started = await identity.startSetup(
      input,
      authHeaders(c.req.raw.headers),
      peer,
    );
    return authorization(started.response, started.browser);
  });
  app.post("/api/identity/login", async (c) => {
    assertMutation(c.req.raw.headers);
    const response = await identity.startLogin(authHeaders(c.req.raw.headers));
    return authorization(response);
  });
  app.get("/api/auth/callback/github", async (c) => {
    const incoming = new URL(c.req.url);
    const request = new Request(
      `${origin.origin}/api/auth/callback/github${incoming.search}`,
      {
        headers: authHeaders(c.req.raw.headers),
      },
    );
    const response = await identity.callback(
      request,
      browser(c.req.raw.headers),
    );
    const location = response.headers.get("location");
    const destination =
      location && URL.canParse(location, origin)
        ? new URL(location, origin)
        : null;
    const headers = cookies(response);
    const successful =
      destination?.origin === origin.origin &&
      ["/setup/confirm", "/workspaces"].includes(destination.pathname) &&
      !destination.search &&
      !destination.hash;
    if (successful && destination) {
      headers.set("Location", destination.pathname);
    } else {
      const setupError =
        destination?.origin === origin.origin &&
        destination.pathname === "/setup";
      const error =
        destination?.searchParams.get("error") === "SIGNUP_CLOSED"
          ? "signup-closed"
          : "failed";
      headers.set(
        "Location",
        `${setupError ? "/setup" : "/login"}?github=${error}`,
      );
    }
    return new Response(null, { status: 303, headers });
  });
  app.post("/api/identity/confirm-operator", async (c) => {
    const input = await mutationInput(c.req.raw);
    await identity.confirm(
      input,
      authHeaders(c.req.raw.headers),
      browser(c.req.raw.headers),
    );
    c.header(
      "Set-Cookie",
      serialize(cookieName, "", { ...cookieOptions, maxAge: 0 }),
    );
    return c.json({ success: true });
  });
  app.post("/api/identity/logout", async (c) => {
    assertMutation(c.req.raw.headers);
    const response = await identity.logout(authHeaders(c.req.raw.headers));
    if (!response.ok) {
      throw new OperationError(
        "AUTH_UNAVAILABLE",
        "Sign-out could not be confirmed. Try again.",
      );
    }

    const headers = cookies(response);
    headers.append(
      "Set-Cookie",
      serialize(cookieName, "", { ...cookieOptions, maxAge: 0 }),
    );
    return Response.json({ success: true }, { headers });
  });

  return {
    // Route registrations retain the outer Hono error and body-limit handlers.
    app,
    readWorkspace(headers: Headers) {
      return identity.currentWorkspace(authHeaders(headers));
    },
    readConfirmation(headers: Headers) {
      return identity.readConfirmation(authHeaders(headers), browser(headers));
    },
  };
}
