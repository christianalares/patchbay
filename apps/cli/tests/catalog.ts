import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

export function catalogKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const der = publicKey.export({ format: "der", type: "spki" });
  return {
    publicKey: der.toString("base64url"),
    privateKey,
    keyId: `sha256:${createHash("sha256").update(der).digest("hex")}`,
  };
}
export function definition(
  providerId = "notes",
  revision = 1,
  url = "https://notes.example/mcp",
) {
  return {
    schemaVersion: 1,
    providerId,
    revision,
    name: "Example Notes",
    summary: "Controlled provider",
    documentation: [],
    setups: [
      {
        id: "remote",
        profile: "mcp-http-v1",
        requires: [],
        target: { url, protocolVersion: "2026-07-28" },
        authentication: { type: "none" },
        guidance: { prerequisites: [], steps: [] },
      },
    ],
  };
}
export async function catalogFixture() {
  const key = catalogKey();
  const traffic: {
    url: string | undefined;
    headers: import("node:http").IncomingHttpHeaders;
  }[] = [];
  let body: string | Buffer = "";
  let responseHeaders: Record<string, string> = {};
  let held = false;
  let aborted = 0;
  const releases: (() => void)[] = [];
  let status = 200;
  const server = createServer(async (request, response) => {
    traffic.push({ url: request.url, headers: request.headers });
    response.on("close", () => {
      if (!response.writableEnded) {
        aborted += 1;
      }
    });
    const selectedBody = body;
    const selectedStatus = status;
    if (held) {
      await new Promise<void>((resolve) => {
        releases.push(resolve);
        response.once("close", resolve);
      });
    }
    response.writeHead(selectedStatus, {
      "Content-Type": "application/json",
      ...responseHeaders,
    });
    response.end(selectedBody);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected address");
  }
  const fixture = {
    aborted: () => aborted,
    url: `http://127.0.0.1:${address.port}/catalog`,
    key,
    traffic,
    raw(
      value: string | Buffer,
      code = 200,
      headers: Record<string, string> = {},
    ) {
      body = value;
      status = code;
      responseHeaders = headers;
    },
    hold() {
      held = true;
    },
    release() {
      held = false;
      for (const release of releases.splice(0)) {
        release();
      }
    },
    signPayload(text: string, keys = [key], domain = "patchbay.catalog.v1\0") {
      const payload = Buffer.from(text);
      const envelope = JSON.stringify({
        formatVersion: 1,
        payload: payload.toString("base64url"),
        signatures: keys.map((signer) => {
          return {
            keyId: signer.keyId,
            signature: sign(
              null,
              Buffer.concat([Buffer.from(domain), payload]),
              signer.privateKey,
            ).toString("base64url"),
          };
        }),
      });
      body = envelope;
      status = 200;
      responseHeaders = {};
      return envelope;
    },
    snapshot(
      sequence: number,
      definitions: unknown[] = [definition()],
      tombstones: unknown[] = [],
      options: {
        keys?: ReturnType<typeof catalogKey>[];
        issuedAt?: string;
        expiresAt?: string;
        catalogId?: string;
      } = {},
    ) {
      const now = Math.floor(Date.now() / 1000) * 1000;
      const payload = Buffer.from(
        JSON.stringify({
          schemaVersion: 1,
          catalogId: options.catalogId ?? "controlled",
          sequence,
          issuedAt:
            options.issuedAt ??
            new Date(now).toISOString().replace(".000Z", "Z"),
          expiresAt:
            options.expiresAt ??
            new Date(now + 86400000).toISOString().replace(".000Z", "Z"),
          definitions,
          tombstones,
        }),
      );
      body = JSON.stringify({
        formatVersion: 1,
        payload: payload.toString("base64url"),
        signatures: (options.keys ?? [key]).map((signer) => {
          return {
            keyId: signer.keyId,
            signature: sign(
              null,
              Buffer.concat([Buffer.from("patchbay.catalog.v1\0"), payload]),
              signer.privateKey,
            ).toString("base64url"),
          };
        }),
      });
      status = 200;
      return body;
    },
    close() {
      this.release();
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  fixture.snapshot(41);
  return fixture;
}

export async function catalogHarness(
  installation: Parameters<
    typeof import("./consumer-installation.js").consumerInstallation
  >[0],
) {
  const { consumerInstallation } = await import("./consumer-installation.js");
  const { expect } = await import("./installation.js");
  const source = await catalogFixture();
  const runtime = await consumerInstallation(installation);
  await runtime.server.stop();
  const server = installation.serve([
    "--origin",
    installation.url,
    "--dev-consumer-oauth",
    "--dev-catalog",
  ]);
  await server.ready();
  async function request(path = "", input?: unknown, method?: string) {
    const response = await fetch(
      `${installation.url}/api/management/v1/catalog${path}`,
      {
        method: method ?? (input === undefined ? "GET" : "POST"),
        headers: runtime.headers,
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      },
    );
    const responseBody = await response.json();
    return { status: response.status, body: responseBody };
  }
  async function configure(sourceValue: unknown) {
    const current = await request();
    const input = {
      revision: current.body.source.revision,
      source: sourceValue,
    };
    const preview = await request("/source/preview", input);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const saved = await request("/source", {
      ...input,
      confirmation: preview.body.confirmation,
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    return saved.body;
  }
  const configuration = {
    url: source.url,
    catalogId: "controlled",
    publicKeys: [source.key.publicKey],
    enabled: true,
    development: true,
  };
  await configure(configuration);
  async function refresh() {
    await installation.advanceClock(61_000);
    return request("/refresh", {});
  }
  const refreshResponse = await refresh();
  expect(refreshResponse.status).toBe(200);
  return {
    ...runtime,
    server,
    source,
    request,
    refresh,
    configure,
    configuration,
    async close() {
      await server.stop();
      await source.close();
    },
  };
}
