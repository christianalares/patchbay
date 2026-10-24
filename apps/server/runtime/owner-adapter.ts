import {
  type Installation,
  invalidCredentials,
  OwnerFailure,
} from "@patchbay/services";
import { tryCatch } from "@patchbay/utils";

export function createOwnerAdapter(installation: Installation, origin: string) {
  const ownerSession = installation.authenticateOwner(origin);

  function assertCanonicalHost(
    headers: Headers,
    rawHeaders?: readonly string[],
  ) {
    if (
      rawHeaders &&
      rawHeaders.filter(
        (_value, index) =>
          index % 2 === 0 && rawHeaders[index]?.toLowerCase() === "host",
      ).length !== 1
    ) {
      throw forbidden();
    }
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
  }

  function assertAuthority(headers: Headers) {
    assertCanonicalHost(headers);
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

  async function readSessionProof(headers: Headers) {
    assertAuthority(headers);
    if (headers.has("authorization")) {
      throw new OwnerFailure(
        "UNAUTHORIZED",
        "Sign in as the Owner to continue.",
      );
    }
    const proof = await ownerSession.auth.api.getSession({
      headers: authHeaders(headers),
      query: { disableCookieCache: true, disableRefresh: true },
    });
    return proof;
  }
  async function currentOwner(headers: Headers) {
    const proof = await readSessionProof(headers);
    return ownerSession.currentOwner(proof);
  }

  async function authorizeManagement(
    headers: Headers,
    mutation = false,
    preempt = false,
  ) {
    assertAuthority(headers);
    const bearer = headers.get("authorization");
    if (bearer !== null) {
      if (headers.has("cookie") || !/^Bearer [^ ,]+$/.test(bearer)) {
        throw new OwnerFailure(
          "UNAUTHORIZED",
          "Use exactly one Management Credential without a browser cookie.",
        );
      }
      if (
        mutation &&
        headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
          "application/json"
      ) {
        throw forbidden();
      }
      if (preempt) {
        const checked = installation.management.authenticate(
          bearer.slice(7),
          false,
        );
        await installation.backup.cancel();
        checked.authority.assert();
      }
      return installation.management.authenticate(bearer.slice(7));
    }
    if (mutation) {
      assertBrowserMutation(headers);
    }
    const proof = await readSessionProof(headers);
    const authority = {
      updateBinding: JSON.stringify(ownerSession.sessionBinding(proof)),
      assert() {
        ownerSession.currentOwner(proof);
      },
    };
    authority.assert();
    if (preempt) {
      await installation.backup.cancel();
      authority.assert();
    }
    return { authority, credential: null };
  }

  return {
    assertAuthority,
    assertCanonicalHost,
    authorizeManagement,
    async managementOwner(headers: Headers) {
      const { authority, credential } = await authorizeManagement(headers);
      return { ...installation.owner.summary(authority), credential };
    },
    assertBrowserMutation,
    async authorize(headers: Headers, preempt = false) {
      const proof = await readSessionProof(headers);
      const authority = {
        updateBinding: JSON.stringify(ownerSession.sessionBinding(proof)),
        assert() {
          ownerSession.currentOwner(proof);
        },
      };
      authority.assert();
      if (preempt) {
        await installation.backup.cancel();
        authority.assert();
      }
      return authority;
    },
    async authorizeUpstream(headers: Headers, mutation = true) {
      if (mutation) {
        assertBrowserMutation(headers);
      }
      const proof = await readSessionProof(headers);
      const browser = ownerSession.sessionBinding(proof);
      return {
        updateBinding: JSON.stringify(browser),
        browser,
        assert() {
          ownerSession.currentOwner(proof);
        },
      };
    },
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
        const [error, result] = await tryCatch(() => {
          return currentOwner(request.headers);
        });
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
      return installation.work.run(async () => {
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
        const [error, input] = await tryCatch(async () => {
          const input: unknown = await request.json();
          return input;
        });
        if (error) {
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
        const result = await ownerSession.login(input, peer, (credentials) => {
          return ownerSession.auth.handler(
            new Request(`${origin}${path}`, {
              method: "POST",
              headers,
              body: JSON.stringify({ ...credentials, rememberMe: true }),
            }),
          );
        });
        if (!result.ok) {
          throw invalidCredentials();
        }
        return Response.json(
          { success: true },
          { headers: responseHeaders(result) },
        );
      });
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
export type OwnerAdapter = ReturnType<typeof createOwnerAdapter>;
