import { once } from "node:events";
import { chmod, link, readFile, rename, stat, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { createInstallation, expect, test } from "./installation.js";
import { identifier, issue, login, password } from "./management.js";
import { createTlsProxy } from "./tls-proxy.js";

async function targetFixture(port: number, status: unknown) {
  const observations: Array<{ path: string; authorized: boolean }> = [];
  const server = createServer((request, response) => {
    observations.push({
      path: request.url ?? "",
      authorized: request.headers.authorization !== undefined,
    });
    if (request.url === "/api/installation/status") {
      response
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(status));
    } else if (request.url === "/api/management/v1/owner") {
      response.writeHead(307, { Location: "/redirected-secret" }).end();
    } else {
      response.writeHead(200).end("{}");
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return {
    observations,
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

test("two installations keep profiles isolated and a URL override cannot send the saved secret elsewhere", async ({
  installation,
}) => {
  const second = await createInstallation();
  try {
    for (const current of [installation, second]) {
      expect((await current.setupOwner(identifier, password)).code).toBe(0);
    }
    const firstServer = installation.serve(["--origin", installation.url]);
    const secondServer = second.serve(["--origin", second.url]);
    await Promise.all([firstServer.ready(), secondServer.ready()]);
    const cliDir = join(installation.directory, "cli");
    const first = await issue(installation.url, await login(installation.url));
    const other = await issue(second.url, await login(second.url));
    for (const [profile, current, token] of [
      ["one", installation, first.token],
      ["two", second, other.token],
    ] as const) {
      const enrolled = await installation
        .launch(
          [
            "auth",
            "login",
            "--url",
            current.url,
            "--profile",
            profile,
            "--cli-dir",
            cliDir,
            "--token-stdin",
            "--json",
          ],
          false,
          token,
        )
        .result();
      expect(enrolled.code, enrolled.stderr).toBe(0);
    }
    const override = await installation
      .launch([
        "connection",
        "list",
        "--url",
        second.url,
        "--profile",
        "one",
        "--cli-dir",
        cliDir,
        "--json",
      ])
      .result();
    expect(JSON.parse(override.stderr).error.code).toBe("TARGET_MISMATCH");
    expect(
      (
        await fetch(`${second.url}/api/management/v1/owner`, {
          headers: { Authorization: `Bearer ${first.token}` },
        })
      ).status,
    ).toBe(401);
    for (const profile of ["one", "two"]) {
      const listed = await installation
        .launch([
          "connection",
          "list",
          "--profile",
          profile,
          "--cli-dir",
          cliDir,
          "--json",
        ])
        .result();
      expect(listed.code, listed.stderr).toBe(0);
      expect(JSON.parse(listed.stdout)).toEqual([]);
    }
    const missingTarget = await installation
      .launch(
        [
          "connection",
          "list",
          "--profile",
          "one",
          "--cli-dir",
          cliDir,
          "--json",
        ],
        false,
        undefined,
        { PATCHBAY_MANAGEMENT_TOKEN: first.token },
      )
      .result();
    expect(JSON.parse(missingTarget.stderr).error.code).toBe("TARGET_REQUIRED");
    expect(missingTarget.stdout + missingTarget.stderr).not.toContain(
      first.token,
    );
    const explicitEnvironment = await installation
      .launch(
        ["connection", "list", "--url", installation.url, "--json"],
        false,
        undefined,
        { PATCHBAY_MANAGEMENT_TOKEN: first.token },
      )
      .result();
    expect(explicitEnvironment.code, explicitEnvironment.stderr).toBe(0);
  } finally {
    await second.dispose();
  }
});

test("replaced installation status prevents saved credential transmission and authenticated redirects are refused", async ({
  installation,
}) => {
  expect((await installation.setupOwner(identifier, password)).code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const issued = await issue(installation.url, await login(installation.url));
  const originalStatus = await installation.status();
  const cliDir = join(installation.directory, "cli");
  const enrolled = await installation
    .launch(
      [
        "auth",
        "login",
        "--url",
        installation.url,
        "--profile",
        "saved",
        "--cli-dir",
        cliDir,
        "--token-stdin",
        "--json",
      ],
      false,
      issued.token,
    )
    .result();
  expect(enrolled.code).toBe(0);
  await server.stop();
  let target = await targetFixture(installation.port, {
    ...originalStatus,
    installationId: "99999999-9999-4999-8999-999999999999",
  });
  try {
    const changed = await installation
      .launch(
        [
          "connection",
          "create",
          "--profile",
          "saved",
          "--cli-dir",
          cliDir,
          "--input-stdin",
          "--json",
        ],
        false,
        JSON.stringify({ connection: {} }),
      )
      .result();
    expect(JSON.parse(changed.stderr).error.code).toBe("INSTALLATION_CHANGED");
    expect(target.observations).toEqual([
      { path: "/api/installation/status", authorized: false },
    ]);
    await target.close();
    target = await targetFixture(installation.port, originalStatus);
    const redirected = await installation
      .launch(
        [
          "auth",
          "login",
          "--url",
          installation.url,
          "--profile",
          "redirect",
          "--cli-dir",
          cliDir,
          "--token-stdin",
          "--json",
        ],
        false,
        issued.token,
      )
      .result();
    expect(JSON.parse(redirected.stderr).error.code).toBe("TARGET_REDIRECTED");
    expect(
      target.observations.filter((observation) => observation.authorized),
    ).toEqual([{ path: "/api/management/v1/owner", authorized: true }]);
    expect(
      target.observations.some(
        (observation) => observation.path === "/redirected-secret",
      ),
    ).toBe(false);
  } finally {
    await target.close();
  }
});

test("private profile storage refuses unsafe permissions, symlinks and hardlinks", async ({
  installation,
}) => {
  expect((await installation.setupOwner(identifier, password)).code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const issued = await issue(installation.url, await login(installation.url));
  const cliDir = join(installation.directory, "cli");
  const enrolled = await installation
    .launch(
      [
        "auth",
        "login",
        "--url",
        installation.url,
        "--profile",
        "safe",
        "--cli-dir",
        cliDir,
        "--token-stdin",
        "--json",
      ],
      false,
      issued.token,
    )
    .result();
  expect(enrolled.code).toBe(0);
  const path = join(cliDir, "safe.json");
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  await chmod(path, 0o644);
  const flags = [
    "connection",
    "list",
    "--profile",
    "safe",
    "--cli-dir",
    cliDir,
    "--json",
  ];
  expect(
    JSON.parse((await installation.launch(flags).result()).stderr).error.code,
  ).toBe("PROFILE_UNSAFE");
  await chmod(path, 0o600);
  await link(path, join(cliDir, "linked.json"));
  expect(
    JSON.parse((await installation.launch(flags).result()).stderr).error.code,
  ).toBe("PROFILE_UNSAFE");
  const { unlink } = await import("node:fs/promises");
  await unlink(join(cliDir, "linked.json"));
  await rename(path, join(cliDir, "original.json"));
  await symlink(join(cliDir, "original.json"), path);
  expect(
    JSON.parse((await installation.launch(flags).result()).stderr).error.code,
  ).toBe("PROFILE_UNAVAILABLE");
  await unlink(path);
  await rename(join(cliDir, "original.json"), path);
  await chmod(cliDir, 0o755);
  expect(
    JSON.parse((await installation.launch(flags).result()).stderr).error.code,
  ).toBe("PROFILE_UNSAFE");
  await chmod(cliDir, 0o700);
  const alias = join(installation.directory, "alias");
  await symlink(cliDir, alias);
  const aliased = await installation
    .launch([
      "connection",
      "list",
      "--profile",
      "safe",
      "--cli-dir",
      alias,
      "--json",
    ])
    .result();
  expect(JSON.parse(aliased.stderr).error.code).toBe("PROFILE_UNSAFE");
});

test("logout during an outage erases the local credential and reports unconfirmed remote revocation", async ({
  installation,
}) => {
  expect((await installation.setupOwner(identifier, password)).code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const issued = await issue(installation.url, await login(installation.url));
  const cliDir = join(installation.directory, "cli");
  expect(
    (
      await installation
        .launch(
          [
            "auth",
            "login",
            "--url",
            installation.url,
            "--profile",
            "outage",
            "--cli-dir",
            cliDir,
            "--token-stdin",
            "--json",
          ],
          false,
          issued.token,
        )
        .result()
    ).code,
  ).toBe(0);
  await server.stop();
  const logout = await installation
    .launch([
      "auth",
      "logout",
      "--profile",
      "outage",
      "--cli-dir",
      cliDir,
      "--json",
    ])
    .result();
  expect(logout.code).toBe(1);
  expect(JSON.parse(logout.stderr).error.code).toBe("REVOCATION_UNCONFIRMED");
  expect(logout.stderr).toContain("Local credential erased");
  await expect(readFile(join(cliDir, "outage.json"))).rejects.toThrow();
  const restarted = installation.serve(["--origin", installation.url]);
  await restarted.ready();
  expect(
    (
      await fetch(`${installation.url}/api/management/v1/owner`, {
        headers: { Authorization: `Bearer ${issued.token}` },
      })
    ).status,
  ).toBe(200);
});

test("non-loopback HTTP requires an enrollment-specific opt-in while invalid TLS sends no credential", async ({
  installation,
}) => {
  const address = Object.values(networkInterfaces())
    .flat()
    .find((value) => value?.family === "IPv4" && !value.internal)?.address;
  expect(
    address,
    "This machine must expose a non-loopback IPv4 interface for the explicit HTTP test",
  ).toBeDefined();
  const origin = `http://${address}:${installation.port}`;
  expect((await installation.setupOwner(identifier, password)).code).toBe(0);
  const server = installation.serve(["--host", "0.0.0.0", "--origin", origin]);
  await server.ready();
  const issued = await issue(origin, await login(origin));
  const cliDir = join(installation.directory, "cli");
  const flags = [
    "auth",
    "login",
    "--url",
    origin,
    "--profile",
    "http",
    "--cli-dir",
    cliDir,
    "--token-stdin",
    "--json",
  ];
  const denied = await installation.launch(flags, false, issued.token).result();
  expect(JSON.parse(denied.stderr).error.code).toBe("INSECURE_TARGET");
  const enrolled = await installation
    .launch([...flags, "--allow-insecure-http"], false, issued.token)
    .result();
  expect(enrolled.code, enrolled.stderr).toBe(0);
  const listed = await installation
    .launch([
      "connection",
      "list",
      "--profile",
      "http",
      "--cli-dir",
      cliDir,
      "--json",
    ])
    .result();
  expect(listed.code, listed.stderr).toBe(0);
  const deniedOther = await installation
    .launch(
      flags.map((value) => (value === "http" ? "other" : value)),
      false,
      issued.token,
    )
    .result();
  expect(JSON.parse(deniedOther.stderr).error.code).toBe("INSECURE_TARGET");
  const proxy = await createTlsProxy(installation.directory, installation.url);
  try {
    const invalidCertificate = await installation
      .launch(
        [
          "auth",
          "login",
          "--url",
          `https://127.0.0.1:${new URL(proxy.origin).port}`,
          "--profile",
          "tls",
          "--cli-dir",
          cliDir,
          "--token-stdin",
          "--json",
        ],
        false,
        issued.token,
      )
      .result();
    expect(JSON.parse(invalidCertificate.stderr).error.code).toBe(
      "TARGET_UNAVAILABLE",
    );
    expect(invalidCertificate.stderr).toContain("TLS");
    expect(proxy.observations).toEqual([]);
  } finally {
    await proxy.close();
  }
});
