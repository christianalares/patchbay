import { ownerLoginSchema } from "@patchbay/contracts";
import { type Installation, OwnerFailure } from "@patchbay/services";
import { tryCatch } from "@patchbay/utils";

export function createOwnerAdapter(installation: Installation, origin: string) {
  const ownerSession = installation.authenticateOwner(origin);

  function assertAuthority(headers: Headers) {
    const host = headers.get("host");
    if (
      !host ||
      !/^(?:\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::[0-9]+)?$/.test(host)
    ) {
      throw forbidden();
    }
    const canonical = new URL(origin);
    if (!URL.canParse(`${canonical.protocol}//${host}`)) {
      throw forbidden();
    }
    const authority = new URL(`${canonical.protocol}//${host}`);
    if (authority.host !== canonical.host) {
      throw forbidden();
    }
    const suppliedOrigin = headers.get("origin");
    if (
      (suppliedOrigin !== null && suppliedOrigin !== origin) ||
      headers.get("sec-fetch-site") === "cross-site"
    ) {
      throw forbidden();
    }
  }

  function assertBrowserMutation(headers: Headers) {
    assertAuthority(headers);
    if (
      headers.has("authorization") ||
      headers.get("origin") !== origin ||
      headers.get("x-patchbay-request") !== "1" ||
      headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
        "application/json"
    ) {
      throw forbidden();
    }
  }

  function authHeaders(headers: Headers) {
    const sanitized = new Headers(headers);
    for (const name of [
      "forwarded",
      "x-forwarded-host",
      "x-forwarded-proto",
      "x-forwarded-for",
      "authorization",
    ]) {
      sanitized.delete(name);
    }
    return sanitized;
  }

  async function currentOwner(headers: Headers) {
    assertAuthority(headers);
    if (headers.has("authorization")) {
      throw new OwnerFailure(
        "UNAUTHORIZED",
        "Sign in as the Owner to continue.",
      );
    }
    const proof = await ownerSession.auth.api.getSession({
      headers: authHeaders(headers),
      query: { disableCookieCache: true },
    });
    return ownerSession.currentOwner(proof);
  }

  return {
    assertAuthority,
    assertBrowserMutation,
    currentOwner,
    async setup(input: unknown, headers: Headers, peer: string) {
      assertBrowserMutation(headers);
      return installation.owner.setup(input, peer);
    },
    async handle(request: Request, peer: string) {
      const path = new URL(request.url).pathname;
      assertAuthority(request.headers);
      if (request.headers.has("authorization")) {
        throw forbidden();
      }
      if (path === "/api/auth/get-session" && request.method === "GET") {
        const [error, result] = await tryCatch(() =>
          currentOwner(request.headers),
        );
        if (
          error &&
          (!(error instanceof OwnerFailure) || error.code !== "UNAUTHORIZED")
        ) {
          throw error;
        }
        return Response.json(result ?? null, {
          headers: { "Cache-Control": "no-store" },
        });
      }
      if (
        request.method !== "POST" ||
        !["/api/auth/sign-in/email", "/api/auth/sign-out"].includes(path)
      ) {
        return Response.json(
          {
            code: "NOT_FOUND",
            message: "This authentication operation is unavailable.",
          },
          { status: 404 },
        );
      }
      assertBrowserMutation(request.headers);
      const headers = authHeaders(request.headers);
      if (path === "/api/auth/sign-out") {
        await currentOwner(request.headers);
        const result = await ownerSession.auth.handler(
          new Request(`${origin}${path}`, {
            method: "POST",
            headers,
            body: "{}",
          }),
        );
        if (!result.ok) {
          throw new OwnerFailure(
            "AUTH_UNAVAILABLE",
            "Sign-out could not be confirmed. Try again.",
          );
        }
        return Response.json(
          { success: true },
          { headers: responseHeaders(result) },
        );
      }
      installation.owner.reserveAttempt("password", peer);
      const [error, input] = await tryCatch(
        () => request.json() as Promise<unknown>,
      );
      const parsed = ownerLoginSchema.safeParse(input);
      if (error || !parsed.success) {
        throw invalidCredentials();
      }
      if (
        typeof input === "object" &&
        input !== null &&
        "callbackURL" in input &&
        input.callbackURL !== undefined &&
        input.callbackURL !== "/connections"
      ) {
        throw forbidden();
      }
      const result = await ownerSession.withLogin(() =>
        ownerSession.auth.handler(
          new Request(`${origin}${path}`, {
            method: "POST",
            headers,
            body: JSON.stringify({ ...parsed.data, rememberMe: true }),
          }),
        ),
      );
      if (!result.ok) {
        throw invalidCredentials();
      }
      return Response.json(
        { success: true },
        { headers: responseHeaders(result) },
      );
    },
  };
}

function responseHeaders(response: Response) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const cookie of response.headers.getSetCookie()) {
    headers.append("Set-Cookie", cookie);
  }
  return headers;
}
function forbidden() {
  return new OwnerFailure(
    "FORBIDDEN",
    "Use the configured Patchbay origin and a same-origin JSON request.",
  );
}
function invalidCredentials() {
  return new OwnerFailure(
    "INVALID_CREDENTIALS",
    "The identifier or password is incorrect.",
  );
}
export type OwnerAdapter = ReturnType<typeof createOwnerAdapter>;
