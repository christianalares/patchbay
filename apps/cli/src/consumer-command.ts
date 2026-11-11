import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { parseArgs } from "node:util";
import {
  auth,
  discoverOAuthServerInfo,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OperationError, tryCatch } from "@patchbay/utils";
import {
  consumerFetch,
  consumerStatus,
  consumerTarget,
  validateDiscovery,
} from "./consumer-network.js";
import {
  type ConsumerFlags,
  type ConsumerProfile,
  consumerStorage,
  withConsumerTokens,
} from "./consumer-profile.js";
import { consumerTools } from "./consumer-tools.js";

export async function consumerCommand(args: string[]) {
  const [operation, ...flags] = args;
  const { values } = parseArgs({
    args: flags,
    options: {
      profile: { type: "string" },
      "consumer-dir": { type: "string" },
      resource: { type: "string" },
      "dev-consumer-oauth": { type: "boolean" },
      "no-browser": { type: "boolean" },
      json: { type: "boolean" },
      query: { type: "string" },
      "connection-id": { type: "string" },
      "tool-id": { type: "string" },
      "input-stdin": { type: "boolean" },
      cursor: { type: "string" },
      limit: { type: "string" },
    },
  });
  if (operation === "status" || operation === "logout") {
    await profileCommand(operation, values);
    return;
  }
  if (["search", "describe", "call"].includes(operation ?? "")) {
    await consumerTools(operation ?? "", values);
    return;
  }
  if (operation !== "login") {
    throw new OperationError(
      "COMMAND_INVALID",
      "Use consumer login --resource URL --profile NAME to enroll through the browser.",
    );
  }
  await login(values);
}

async function profileCommand(
  operation: "status" | "logout",
  flags: ConsumerFlags,
) {
  const storage = await consumerStorage(flags);
  const unlock = await storage.lock();
  try {
    const profile = await storage.read();
    if (!profile) {
      throw new OperationError(
        "CONSUMER_PROFILE_UNAVAILABLE",
        "Use consumer login to enroll this profile.",
      );
    }
    const target = consumerTarget(profile.resource, profile.development);
    if (
      (flags.resource && flags.resource !== target.resource) ||
      profile.issuer !== target.issuer ||
      (profile.tokens && profile.tokens.issuer !== target.issuer) ||
      (profile.client && profile.client.issuer !== target.issuer)
    ) {
      throw new OperationError(
        "CONSUMER_TARGET_MISMATCH",
        "This profile is bound to another issuer/resource. Check its target before using it.",
      );
    }
    if (operation === "status") {
      process.stdout.write(
        `${JSON.stringify({ profile: storage.name, resource: profile.resource, issuer: profile.issuer, installationId: profile.installationId, authorized: profile.tokens !== undefined, expiresAt: profile.expiresAt ?? null, development: profile.development })}\n`,
      );
      return;
    }
    const [error] = await tryCatch(async () => {
      await consumerStatus(target, profile);
      const fetchFn = consumerFetch(target);
      const discovery = await discoverOAuthServerInfo(target.resource, {
        resourceMetadataUrl: new URL(target.metadata),
        fetchFn,
      });
      validateDiscovery(target, discovery);
      if (!profile.client || !profile.tokens) {
        throw new Error("No known remote credential");
      }
      const body = new URLSearchParams({
        token: profile.tokens.refresh_token ?? profile.tokens.access_token,
        client_id: profile.client.client_id,
      });
      const headers: Record<string, string> = {
        "Content-Type": "application/x-www-form-urlencoded",
      };
      if (profile.client.client_secret) {
        headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(profile.client.client_id)}:${encodeURIComponent(profile.client.client_secret)}`).toString("base64")}`;
      }
      const response = await fetchFn(`${target.issuer}/revoke`, {
        method: "POST",
        headers,
        body,
      });
      if (!response.ok) {
        throw new Error("Revocation unconfirmed");
      }
    });
    await storage.remove();
    if (error) {
      throw new OperationError(
        "CONSUMER_REVOCATION_UNCONFIRMED",
        "Local consumer profile erased; remote revocation is unconfirmed. Ask the Owner to revoke its Client Authorization when the installation is available.",
      );
    }
    process.stdout.write(
      `${JSON.stringify({ loggedOut: true, remoteRevoked: true, profile: storage.name })}\n`,
    );
  } finally {
    await unlock();
  }
}

async function login(
  flags: ConsumerFlags & { "no-browser"?: boolean; json?: boolean },
) {
  if (!flags.resource) {
    throw new OperationError(
      "CONSUMER_TARGET_REQUIRED",
      "consumer login requires the exact --resource URL shared by the Owner.",
    );
  }
  const target = consumerTarget(
    flags.resource,
    flags["dev-consumer-oauth"] === true,
  );
  const storage = await consumerStorage(flags, true);
  const unlock = await storage.lock();
  let retainLock = false;
  const state = randomBytes(32).toString("base64url");
  let callbackOrigin = "http://127.0.0.1";
  let pending = true;
  let acceptCallback: (params: URLSearchParams) => void = () => {};
  const callback = new Promise<URLSearchParams>((resolve) => {
    acceptCallback = resolve;
  });
  const listener = createServer((request, response) => {
    if (!URL.canParse(request.url ?? "/", callbackOrigin)) {
      response
        .writeHead(400, { "Content-Type": "text/plain" })
        .end("Invalid authorization callback.");
      return;
    }
    const url = new URL(request.url ?? "/", callbackOrigin);
    const keys = [...url.searchParams.keys()];
    const denied = url.searchParams.has("error");
    const allowed = denied
      ? ["state", "iss", "error", "error_description", "error_uri"]
      : ["state", "iss", "code"];
    const valid =
      pending &&
      request.method === "GET" &&
      request.headers.host === new URL(callbackOrigin).host &&
      url.origin === callbackOrigin &&
      url.pathname === "/callback" &&
      url.searchParams.get("state") === state &&
      url.searchParams.get("iss") === target.issuer &&
      keys.every((key) => {
        return (
          allowed.includes(key) &&
          url.searchParams.getAll(key).length === 1 &&
          (url.searchParams.get(key)?.length ?? 0) <=
            (key === "error_uri"
              ? 2048
              : key === "error_description"
                ? 1024
                : 512)
        );
      }) &&
      Boolean(url.searchParams.get("code") || url.searchParams.get("error"));
    if (!valid) {
      response
        .writeHead(400, {
          "Content-Type": "text/plain",
          "Cache-Control": "no-store",
        })
        .end("Invalid authorization callback.");
      return;
    }
    pending = false;
    acceptCallback(url.searchParams);
    response
      .writeHead(200, {
        "Content-Type": "text/html",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      })
      .end(
        denied
          ? "<!doctype html><h1>Authorization denied</h1><p>Return to the terminal.</p>"
          : "<!doctype html><h1>Client authorized</h1><p>Return to the terminal.</p>",
      );
  });
  try {
    if (await storage.read(true)) {
      throw new OperationError(
        "CONSUMER_PROFILE_EXISTS",
        "This consumer profile already exists. Use consumer logout before enrolling a new authorization, or choose a separate profile.",
      );
    }
    const status = await consumerStatus(target);
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const address = listener.address();
    if (!address || typeof address === "string") {
      throw new Error("Callback unavailable");
    }
    const redirect = `http://127.0.0.1:${address.port}/callback`;
    callbackOrigin = new URL(redirect).origin;
    let profile: ConsumerProfile = {
      resource: target.resource,
      issuer: target.issuer,
      installationId: status.installationId,
      development: flags["dev-consumer-oauth"] === true,
      redirect,
    };
    let discovery: OAuthDiscoveryState | undefined;
    const provider: OAuthClientProvider = {
      redirectUrl: redirect,
      clientMetadata: {
        client_name: "Patchbay consumer CLI",
        application_type: "native",
        redirect_uris: [redirect],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: "mcp",
      },
      state: () => state,
      clientInformation: () => profile.client,
      async saveClientInformation(client) {
        profile = { ...profile, client: { ...client, issuer: target.issuer } };
        await storage.write(profile);
      },
      tokens: () => profile.tokens,
      async saveTokens(tokens) {
        profile = withConsumerTokens(profile, tokens);
        const [error] = await tryCatch(() => storage.write(profile));
        if (error) {
          retainLock = true;
          throw new OperationError(
            "CONSUMER_ENROLLMENT_UNCERTAIN",
            "Authorization tokens could not be durably saved. Inspect the private profile lock, then use consumer logout/login to enroll again; do not replay the code.",
          );
        }
      },
      async saveCodeVerifier(verifier) {
        profile = { ...profile, verifier };
        await storage.write(profile);
      },
      codeVerifier() {
        if (!profile.verifier) {
          throw new Error("Missing verifier");
        }
        return profile.verifier;
      },
      discoveryState: () => discovery,
      async saveDiscoveryState(value) {
        validateDiscovery(target, value);
        discovery = value;
        profile = {
          ...profile,
          discovery: {
            authorizationServerUrl: value.authorizationServerUrl,
            resourceMetadataUrl: target.metadata,
          },
        };
        await storage.write(profile);
      },
      async validateResourceURL(server, resource) {
        if (
          String(server) !== target.resource ||
          resource !== target.resource
        ) {
          throw new OperationError(
            "CONSUMER_TARGET_MISMATCH",
            "OAuth resource differs from the exact requested Access Group URL.",
          );
        }
        return new URL(target.resource);
      },
      async invalidateCredentials() {
        throw new OperationError(
          "CONSUMER_ENROLLMENT_FAILED",
          "Authorization failed. Use consumer logout, then consumer login to start a fresh browser enrollment.",
        );
      },
      redirectToAuthorization(url) {
        if (
          url.origin !== target.origin ||
          url.pathname !== "/oauth/authorize" ||
          url.searchParams.get("resource") !== target.resource ||
          url.searchParams.get("state") !== state
        ) {
          throw new Error("Invalid authorization target");
        }
        process.stdout.write(
          flags.json
            ? `${JSON.stringify({ authorizationUrl: url.href })}\n`
            : `Open this URL to authorize this consumer:\n${url.href}\n`,
        );
        if (!flags["no-browser"]) {
          const opener =
            process.platform === "darwin"
              ? "open"
              : process.platform === "win32"
                ? "explorer.exe"
                : "xdg-open";
          const child = spawn(opener, [url.href], { stdio: "ignore" });
          child.on("error", () => {
            process.stderr.write(
              "Open the authorization URL above in your browser.\n",
            );
          });
          child.unref();
        }
      },
    };
    const fetchFn = consumerFetch(target);
    const challenge = await fetchFn(target.resource);
    if (
      challenge.status !== 401 ||
      !challenge.headers
        .get("www-authenticate")
        ?.includes(`resource_metadata="${target.metadata}"`)
    ) {
      throw new Error("Invalid resource challenge");
    }
    await auth(provider, {
      serverUrl: target.resource,
      resourceMetadataUrl: new URL(target.metadata),
      fetchFn,
    });
    const timeout = setTimeout(() => {
      listener.closeAllConnections();
      listener.close();
    }, 300000);
    try {
      const params = await Promise.race([
        callback,
        once(listener, "close").then(() => {
          throw new OperationError(
            "CONSUMER_ENROLLMENT_EXPIRED",
            "Browser authorization timed out. Use consumer logout/login to start again.",
          );
        }),
      ]);
      if (params.has("error")) {
        throw new OperationError(
          "CONSUMER_ENROLLMENT_DENIED",
          "Browser authorization was denied. Use consumer logout/login to start again.",
        );
      }
      const transport = new StreamableHTTPClientTransport(
        new URL(target.resource),
        { authProvider: provider, fetch: fetchFn },
      );
      const [error] = await tryCatch(() => transport.finishAuth(params));
      if (error) {
        throw error instanceof OperationError
          ? error
          : new OperationError(
              "CONSUMER_ENROLLMENT_UNCERTAIN",
              "Authorization exchange failed or its result was lost. Do not replay the code. Use consumer logout, then consumer login for a new browser enrollment.",
            );
      }
    } finally {
      clearTimeout(timeout);
    }
    process.stdout.write(
      `${JSON.stringify({ authorized: true, profile: storage.name, resource: target.resource, installationId: status.installationId })}\n`,
    );
  } finally {
    listener.closeAllConnections();
    listener.close();
    await unlock(retainLock);
  }
}
