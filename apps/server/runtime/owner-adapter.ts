import {
  type Installation,
  invalidCredentials,
  OwnerFailure,
} from "@patchbay/services";
import { tryCatch } from "@patchbay/utils";

export function createOwnerAdapter(installation: Installation, origin: string) {
  const sessions = new Map<
    string,
    ReturnType<typeof installation.authenticateOwner>
  >();

  function assertRequestHost(headers: Headers, rawHeaders?: readonly string[]) {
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
    if (!URL.canParse(`http://${host}`)) {
      throw forbidden();
    }
    return host;
  }

  function assertCanonicalHost(
    headers: Headers,
    rawHeaders?: readonly string[],
  ) {
    const host = assertRequestHost(headers, rawHeaders);
    const canonical = new URL(origin);
    const authority = new URL(`${canonical.protocol}//${host}`);
    if (authority.host !== canonical.host) {
      throw forbidden();
    }
  }

  function requestOrigin(headers: Headers) {
    const host = assertRequestHost(headers);
    const protocol = headers.get("x-forwarded-proto") ?? "http";
    if (protocol !== "http" && protocol !== "https") {
      throw forbidden();
    }
    return new URL(`${protocol}://${host}`).origin;
  }

  function ownerSessionFor(headers: Headers) {
    const requestedOrigin = requestOrigin(headers);
    let session = sessions.get(requestedOrigin);
    sessions.delete(requestedOrigin);
    if (!session) {
      session = installation.authenticateOwner(requestedOrigin);
    }
    sessions.set(requestedOrigin, session);
    if (sessions.size > 16) {
      const oldest = sessions.keys().next().value;
      if (oldest !== undefined) {
        sessions.delete(oldest);
      }
    }
    return session;
  }

  function assertAuthority(headers: Headers) {
    const expectedOrigin = requestOrigin(headers);
    const suppliedOrigin = headers.get("origin");
    if (
      (suppliedOrigin !== null && suppliedOrigin !== expectedOrigin) ||
      headers.get("sec-fetch-site") === "cross-site"
    ) {
      throw forbidden();
    }
  }

  function assertBrowserMutation(headers: Headers) {
    assertAuthority(headers);
    if (
      headers.has("authorization") ||
      headers.get("origin") !== requestOrigin(headers) ||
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
    const ownerSession = ownerSessionFor(headers);
    const proof = await ownerSession.auth.api.getSession({
      headers: authHeaders(headers),
      query: { disableCookieCache: true, disableRefresh: true },
    });
    return { proof, ownerSession };
  }
  async function currentOwner(headers: Headers) {
    const { proof, ownerSession } = await readSessionProof(headers);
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
    const { proof, ownerSession } = await readSessionProof(headers);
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
    assertRequestHost,
    requestOrigin,
    authorizeManagement,
    async managementOwner(headers: Headers) {
      const { authority, credential } = await authorizeManagement(headers);
      return { ...installation.owner.summary(authority), credential };
    },
    assertBrowserMutation,
    async authorize(headers: Headers, preempt = false) {
      const { proof, ownerSession } = await readSessionProof(headers);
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
      const { proof, ownerSession } = await readSessionProof(headers);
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
      const ownerSession = ownerSessionFor(request.headers);
      const requestedOrigin = requestOrigin(request.headers);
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
            new Request(`${requestedOrigin}${path}`, {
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
            new Request(`${requestedOrigin}${path}`, {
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
    "Use the same Patchbay origin and a same-origin JSON request.",
  );
}
export type OwnerAdapter = ReturnType<typeof createOwnerAdapter>;
