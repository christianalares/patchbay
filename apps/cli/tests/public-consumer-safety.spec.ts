import { once } from "node:events";
import { createConnection, createServer } from "node:net";
import { consumerInstallation } from "./consumer-installation.js";
import { httpRequest } from "./http.js";
import { createInstallation, expect, test } from "./installation.js";

async function rawRequest(port: number, target: string, headers: string[]) {
  return new Promise<string>((resolve, reject) => {
    const socket = createConnection(port, "127.0.0.1");
    const chunks: Buffer[] = [];
    socket.setTimeout(5_000, () => {
      socket.destroy();
      reject(new Error("Wire request timed out"));
    });
    socket.on("data", (chunk: Buffer) => chunks.push(chunk));
    socket.on("error", reject);
    socket.on("end", () => resolve(Buffer.concat(chunks).toString()));
    socket.on("connect", () => {
      socket.end(
        `GET ${target} HTTP/1.1\r\n${headers.join("\r\n")}\r\nConnection: close\r\n\r\n`,
      );
    });
  });
}

test("public ingress rejects raw path and Host bypasses before reaching private handlers", async ({
  installation,
}) => {
  const app = await consumerInstallation(installation);
  const group = await app.group("Published");
  const other = await app.group("Private");
  const publicPort = await createInstallation();
  const origin = "https://public-ingress.example";
  try {
    await app.server.stop();
    const server = installation.serve([
      "--origin",
      app.origin,
      "--dev-consumer-oauth",
      "--public-origin",
      origin,
      "--public-access-group",
      group.id,
      "--public-port",
      String(publicPort.port),
    ]);
    await server.ready();
    const headers = [`Host: ${new URL(origin).host}`];
    for (const path of [
      "/connections",
      "/api/management/v1/connections",
      "/api/auth/sign-in/email",
      `/mcp/${other.id}`,
      `/mcp/${group.id}/`,
      `/MCP/${group.id}`,
      `/mcp%2f${group.id}`,
      `/mcp/${group.id}%2f..%2f${other.id}`,
      "/%2e%2e/api/management/v1/connections",
      "/oauth/../settings",
      "/oauth/%2e%2e/settings",
      "/oauth/authorize/../../settings",
      "/assets/consumer.js/../../settings",
      "/assets/%63onsumer.js",
      "//oauth/register",
      "/oauth/userinfo",
      "/oauth/register/",
      "/_serverFn/test",
      `http://public-ingress.example/mcp/${group.id}`,
    ]) {
      const response = await rawRequest(publicPort.port, path, headers);
      expect(response.split("\r\n")[0], path).toContain(" 404 ");
      expect(response).not.toContain("Owner sign in");
    }
    for (const spoofed of [
      [`Host: ${new URL(app.origin).host}`],
      ["Host: attacker.example", "X-Forwarded-Host: public-ingress.example"],
      [...headers, ...headers],
      ["Host: public-ingress.example:443", "Host: attacker.example"],
    ]) {
      const response = await rawRequest(
        publicPort.port,
        `/mcp/${group.id}`,
        spoofed,
      );
      expect(response.split("\r\n")[0]).toMatch(/ (400|403) /);
    }
    const metadata = await httpRequest(
      `${publicPort.url}/.well-known/oauth-authorization-server`,
      {
        headers: {
          Host: new URL(origin).host,
          "X-Forwarded-Host": new URL(app.origin).host,
          "X-Forwarded-Proto": "http",
          Forwarded: `host=${new URL(app.origin).host};proto=http`,
        },
      },
    );
    expect(metadata.status).toBe(200);
    expect(await metadata.json()).toMatchObject({ issuer: `${origin}/oauth` });
    expect(
      (
        await httpRequest(`${publicPort.url}/mcp/${group.id}`, {
          headers: { Host: new URL(origin).host },
        })
      ).status,
    ).toBe(401);
    const privateAlias = await httpRequest(`${app.origin}/mcp/${group.id}`, {
      headers: { Host: new URL(origin).host },
    });
    expect(privateAlias.status).toBe(403);
    expect((await fetch(`${app.origin}/health/ready`)).status).toBe(200);
  } finally {
    await publicPort.dispose();
  }
});

test("incomplete or unsafe public ingress configuration is rejected before serving", async ({
  installation,
}) => {
  const groupId = "11111111-1111-4111-8111-111111111111";
  const valid = [
    "--public-origin",
    "https://public-ingress.example",
    "--public-access-group",
    groupId,
    "--public-port",
    "7332",
  ];
  for (const flags of [
    ["--public-origin", "https://public-ingress.example"],
    ["--public-port", "7332"],
    ["--public-origin", "http://public-ingress.example", ...valid.slice(2)],
    [
      "--public-origin",
      "https://user:secret@public-ingress.example",
      ...valid.slice(2),
    ],
    [
      "--public-origin",
      "https://public-ingress.example/path",
      ...valid.slice(2),
    ],
    [
      "--public-origin",
      "https://public-ingress.example/#fragment",
      ...valid.slice(2),
    ],
    [
      "--public-origin",
      "https://public-ingress.example/?query=1",
      ...valid.slice(2),
    ],
    ["--public-origin", "not-an-origin", ...valid.slice(2)],
    [...valid.slice(0, 3), "not-a-group", ...valid.slice(4)],
    [...valid.slice(0, 5), "0"],
    [...valid.slice(0, 5), "65536"],
    [...valid.slice(0, 5), String(installation.port)],
    ["--origin", "https://public-ingress.example", ...valid],
  ]) {
    const result = await installation.serve(flags).result();
    expect(result.code, JSON.stringify(flags)).toBe(1);
    expect(result.stderr).toContain("CONFIG_INVALID");
  }
});

test("an occupied public port or missing group cannot leave a partial installation serving", async ({
  installation,
}) => {
  const app = await consumerInstallation(installation);
  const group = await app.group("Published");
  const occupied = createServer();
  occupied.listen(0, "127.0.0.1");
  await once(occupied, "listening");
  const address = occupied.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected a port");
  }
  const flags = [
    "--origin",
    app.origin,
    "--dev-consumer-oauth",
    "--public-origin",
    "https://public-ingress.example",
    "--public-access-group",
    group.id,
    "--public-port",
    String(address.port),
  ];
  try {
    await app.server.stop();
    const occupiedResult = await installation.serve(flags).result();
    expect(occupiedResult.code).toBe(1);
    expect(occupiedResult.stderr).toContain("LISTEN_FAILED");
    await expect(fetch(`${app.origin}/health/ready`)).rejects.toThrow();
    occupied.close();
    await once(occupied, "close");
    const missing = [...flags];
    missing[missing.indexOf("--public-access-group") + 1] =
      "11111111-1111-4111-8111-111111111111";
    const missingResult = await installation.serve(missing).result();
    expect(missingResult.code).toBe(1);
    expect(missingResult.stderr).toContain("CONFIG_INVALID");
    const server = installation.serve(flags);
    await server.ready();
    expect(
      (
        await httpRequest(`http://127.0.0.1:${address.port}/mcp/${group.id}`, {
          headers: { Host: "public-ingress.example" },
        })
      ).status,
    ).toBe(401);
    await server.stop();
    const privateOnly = app.serve();
    await privateOnly.ready();
  } finally {
    if (occupied.listening) {
      occupied.close();
      await once(occupied, "close");
    }
  }
});
