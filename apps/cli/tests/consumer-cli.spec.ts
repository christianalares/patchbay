import { randomUUID } from "node:crypto";
import {
  chmod,
  link,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { consumerGateway } from "./consumer-gateway.js";
import { consumerInstallation } from "./consumer-installation.js";
import { readHttpResponse } from "./http.js";
import { expect, test } from "./installation.js";
import { browserHeaders, identifier, password } from "./management.js";
import { createTlsProxy } from "./tls-proxy.js";
import { upstreamFixture } from "./upstream.js";

async function enroll(
  installation: Parameters<typeof consumerInstallation>[0],
  page: Page,
  group: { resource: string; password: string },
  profile = "bot",
  expectedCode = 0,
  environment: Record<string, string> = {},
) {
  const directory = join(installation.directory, "consumer-profiles");
  const command = installation.launch(
    [
      "consumer",
      "login",
      "--resource",
      group.resource,
      "--profile",
      profile,
      "--consumer-dir",
      directory,
      ...(group.resource.startsWith("http:") ? ["--dev-consumer-oauth"] : []),
      "--no-browser",
      "--json",
    ],
    false,
    undefined,
    environment,
  );
  await expect
    .poll(() => command.output().stdout || command.output().stderr)
    .not.toBe("");
  expect(command.output().stdout, command.output().stderr).not.toBe("");
  const handoff = JSON.parse(command.output().stdout.split("\n")[0] ?? "{}");
  expect(handoff.authorizationUrl, command.output().stderr).toBeTruthy();
  const url = new URL(handoff.authorizationUrl);
  expect(url.searchParams.get("resource")).toBe(group.resource);
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("state")).toBeTruthy();
  await page.goto(url.href);
  if (
    await page.getByLabel("Enrollment Password", { exact: true }).isVisible()
  ) {
    await page
      .getByLabel("Enrollment Password", { exact: true })
      .fill(group.password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await page
    .getByRole("button", { name: "Authorize client", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Client authorized" }),
  ).toBeVisible();
  const result = await command.result();
  expect(result.code, result.stderr).toBe(expectedCode);
  return {
    directory,
    result,
    flags: ["--consumer-dir", directory, "--profile", profile],
  };
}

test("consumer CLI completes browser consent and keeps a private independent profile", async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation);
  const group = await app.group("CLI bots");
  const consumer = await enroll(installation, page, group);
  const directory = await stat(consumer.directory);
  const file = await stat(join(consumer.directory, "bot.json"));
  expect(directory.mode & 0o777).toBe(0o700);
  expect(file.mode & 0o777).toBe(0o600);
  const contents = await readFile(join(consumer.directory, "bot.json"), "utf8");
  expect(contents).not.toContain(group.password);
  expect(contents).not.toContain("codeVerifier");
  const saved = JSON.parse(contents);
  expect(saved.resource).toBe(group.resource);
  expect(saved.issuer).toBe(`${installation.url}/oauth`);
  expect(saved.tokens.refresh_token).toBeTruthy();
  expect(consumer.result.stdout).not.toContain(saved.tokens.access_token);
  expect(consumer.result.stderr).not.toContain(saved.tokens.refresh_token);
  const authorizations = await app.authorizations(group.id);
  expect(authorizations).toHaveLength(1);
});

test("code exchange errors cannot log provider text or retry a consumed code", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Exchange failure");
    gateway.controls.token = "error";
    const consumer = await enroll(installation, page, group, "failed", 1);
    expect(consumer.result.stderr).not.toContain("token-error-secret-canary");
    expect(
      gateway.requests.filter((request) => request.path === "/oauth/token"),
    ).toHaveLength(1);
    expect(consumer.result.stderr).toContain("consumer login");
  } finally {
    await gateway.close();
  }
});

async function connectedGroup(
  installation: Parameters<typeof consumerInstallation>[0],
  origin = installation.url,
) {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation, origin);
  const group = await app.group("CLI tools");
  const response = await fetch(`${origin}/api/management/v1/connections`, {
    method: "POST",
    headers: app.headers,
    body: JSON.stringify({
      name: "Work",
      providerName: "Memories",
      endpoint: upstream.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: { type: "bearer", secret: "cli-upstream-secret-canary" },
    }),
  });
  expect(response.status).toBe(200);
  const connection = await response.json();
  const probe = await fetch(
    `${origin}/api/management/v1/connections/${connection.id}/probe`,
    { method: "POST", headers: app.headers },
  );
  expect(probe.status).toBe(200);
  const grant = await fetch(
    `${origin}/api/management/v1/access-groups/${group.id}/grants/${connection.id}`,
    {
      method: "PUT",
      headers: app.headers,
      body: JSON.stringify({ revision: group.revision, mode: "all" }),
    },
  );
  expect(grant.status).toBe(200);
  return { app, upstream, group, connection };
}

test("consumer CLI searches describes and invokes the permitted exact Connection in readable and JSON output", async ({
  installation,
  page,
}) => {
  const harness = await connectedGroup(installation);
  try {
    const consumer = await enroll(installation, page, harness.group);
    const search = await installation
      .launch([
        "consumer",
        "search",
        ...consumer.flags,
        "--query",
        "search",
        "--json",
      ])
      .result();
    expect(search.code, search.stderr).toBe(0);
    const item = JSON.parse(search.stdout).structuredContent.items[0];
    expect(item.connectionId).toBe(harness.connection.id);
    const describe = await installation
      .launch([
        "consumer",
        "describe",
        ...consumer.flags,
        "--connection-id",
        item.connectionId,
        "--tool-id",
        item.toolId,
        "--json",
      ])
      .result();
    expect(describe.code, describe.stderr).toBe(0);
    expect(
      JSON.parse(describe.stdout).structuredContent.inputSchema.required,
    ).toEqual(["query"]);
    const call = await installation
      .launch(
        ["consumer", "call", ...consumer.flags, "--input-stdin"],
        false,
        JSON.stringify({
          connectionId: item.connectionId,
          toolId: item.toolId,
          definitionFingerprint: item.definitionFingerprint,
          arguments: { query: "invoice" },
        }),
      )
      .result();
    expect(call.code, call.stderr).toBe(0);
    expect(call.stdout).toContain("Selected account result");
    expect(
      harness.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toMatchObject([
      {
        authorization: "Bearer cli-upstream-secret-canary",
        arguments: { query: "invoice" },
      },
    ]);
    expect(
      `${search.stdout}${describe.stdout}${call.stdout}${call.stderr}`,
    ).not.toContain("cli-upstream-secret-canary");
  } finally {
    await harness.upstream.close();
  }
});

test("consumer and server restarts continue with one serialized rotating refresh across concurrent processes", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Unattended bots");
    const consumer = await enroll(installation, page, group);
    const originalText = await readFile(
      join(consumer.directory, "bot.json"),
      "utf8",
    );
    const original = JSON.parse(originalText);
    await app.server.stop();
    await installation.advanceClock(301000);
    const restarted = app.serve();
    await restarted.ready();
    const results = await Promise.all(
      Array.from({ length: 3 }, () => {
        return installation
          .launch(["consumer", "search", ...consumer.flags, "--json"])
          .result();
      }),
    );
    for (const result of results) {
      expect(result.code, result.stderr).toBe(0);
    }
    const replacements = gateway.requests.filter((request) => {
      return (
        request.path === "/oauth/token" && request.grantType === "refresh_token"
      );
    });
    expect(replacements).toHaveLength(1);
    expect(new URLSearchParams(replacements[0]?.body).get("resource")).toBe(
      group.resource,
    );
    expect(new URLSearchParams(replacements[0]?.body).has("scope")).toBe(false);
    const updatedText = await readFile(
      join(consumer.directory, "bot.json"),
      "utf8",
    );
    const updated = JSON.parse(updatedText);
    expect(updated.tokens.refresh_token).not.toBe(
      original.tokens.refresh_token,
    );
    expect(updated.tokens.access_token).not.toBe(original.tokens.access_token);
    expect(
      results.map((result) => result.stdout + result.stderr).join(""),
    ).not.toContain(updated.tokens.refresh_token);
    await restarted.stop();
    const twice = app.serve();
    await twice.ready();
    const again = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(again.code, again.stderr).toBe(0);
    expect(
      gateway.requests.filter(
        (request) => request.grantType === "refresh_token",
      ),
    ).toHaveLength(1);
  } finally {
    await gateway.close();
  }
});

test("consumer logout revokes only its authorization and erases its private local profile", async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation);
  const group = await app.group("Logout clients");
  const first = await enroll(installation, page, group, "first");
  const sibling = await enroll(installation, page, group, "sibling");
  const status = await installation
    .launch(["consumer", "status", ...first.flags, "--json"])
    .result();
  expect(status.code, status.stderr).toBe(0);
  expect(JSON.parse(status.stdout)).toMatchObject({
    profile: "first",
    resource: group.resource,
    authorized: true,
  });
  const logout = await installation
    .launch(["consumer", "logout", ...first.flags, "--json"])
    .result();
  expect(logout.code, logout.stderr).toBe(0);
  expect(JSON.parse(logout.stdout)).toMatchObject({
    loggedOut: true,
    remoteRevoked: true,
  });
  await expect(stat(join(first.directory, "first.json"))).rejects.toThrow();
  const authorizations = await app.authorizations(group.id);
  expect(
    authorizations.filter((item) => item.status === "active"),
  ).toHaveLength(1);
  const again = await installation
    .launch(["consumer", "search", ...sibling.flags, "--json"])
    .result();
  expect(again.code, again.stderr).toBe(0);
});

test("a 401 after dispatch never replays a CLI invocation and reports possible execution", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  const harness = await connectedGroup(installation, gateway.origin);
  try {
    const consumer = await enroll(installation, page, harness.group);
    const search = await installation
      .launch([
        "consumer",
        "search",
        ...consumer.flags,
        "--connection-id",
        harness.connection.id,
        "--json",
      ])
      .result();
    expect(search.code, search.stderr).toBe(0);
    const item = JSON.parse(search.stdout).structuredContent.items[0];
    gateway.controls.mcp = 401;
    const result = await installation
      .launch(
        ["consumer", "call", ...consumer.flags, "--input-stdin", "--json"],
        false,
        JSON.stringify({
          connectionId: item.connectionId,
          toolId: item.toolId,
          definitionFingerprint: item.definitionFingerprint,
          arguments: { query: "side effect" },
        }),
      )
      .result();
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("may have executed");
    expect(result.stderr).toContain("consumer login");
    expect(result.stderr).not.toContain("mcp-error-secret-canary");
    expect(
      gateway.requests.filter((request) => {
        return request.body.includes('"patchbay.call"');
      }),
    ).toHaveLength(1);
    expect(
      gateway.requests.filter(
        (request) => request.grantType === "refresh_token",
      ),
    ).toHaveLength(0);
    expect(
      harness.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toHaveLength(1);
  } finally {
    await harness.upstream.close();
    await gateway.close();
  }
});

for (const failure of [403, "lost", "header"] as const) {
  test(`CLI invocation is sent once after ${failure} response and does not refresh or open consent`, async ({
    installation,
    page,
  }) => {
    const gateway = await consumerGateway(installation.url);
    const harness = await connectedGroup(installation, gateway.origin);
    try {
      const consumer = await enroll(installation, page, harness.group);
      const search = await installation
        .launch([
          "consumer",
          "search",
          ...consumer.flags,
          "--connection-id",
          harness.connection.id,
          "--json",
        ])
        .result();
      expect(search.code, search.stderr).toBe(0);
      const item = JSON.parse(search.stdout).structuredContent.items[0];
      gateway.controls.mcp = failure;
      const result = await installation
        .launch(
          ["consumer", "call", ...consumer.flags, "--input-stdin", "--json"],
          false,
          JSON.stringify({
            connectionId: item.connectionId,
            toolId: item.toolId,
            definitionFingerprint: item.definitionFingerprint,
            arguments: { query: "once" },
          }),
        )
        .result();
      expect(result.code).toBe(1);
      expect(result.stderr).not.toContain("mcp-error-secret-canary");
      expect(result.stdout).not.toContain("authorizationUrl");
      expect(
        gateway.requests.filter((request) => {
          return request.body.includes('"patchbay.call"');
        }),
      ).toHaveLength(1);
      expect(
        gateway.requests.filter(
          (request) => request.grantType === "refresh_token",
        ),
      ).toHaveLength(0);
      expect(
        harness.upstream.calls.filter((call) => call.method === "tools/call"),
      ).toHaveLength(1);
    } finally {
      await harness.upstream.close();
      await gateway.close();
    }
  });
}

test("lost rotating refresh response disables old tokens durably and never retries them", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Lost refresh");
    const consumer = await enroll(installation, page, group);
    await installation.advanceClock(301000);
    gateway.controls.token = "lost";
    const first = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(first.code).toBe(1);
    expect(first.stderr).toContain("CONSUMER_REFRESH_UNCERTAIN");
    expect(first.stderr).toContain("consumer login");
    delete gateway.controls.token;
    const again = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(again.code).toBe(1);
    expect(again.stderr).toContain("consumer login");
    expect(
      gateway.requests.filter(
        (request) => request.grantType === "refresh_token",
      ),
    ).toHaveLength(1);
    const savedText = await readFile(
      join(consumer.directory, "bot.json"),
      "utf8",
    );
    const saved = JSON.parse(savedText);
    expect(saved.tokens).toBeUndefined();
  } finally {
    await gateway.close();
  }
});

test("revoking one profile and resetting its group fail with enrollment guidance while another group continues", async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation);
  const group = await app.group("Revoked clients");
  const other = await app.group("Other clients");
  const first = await enroll(installation, page, group, "first");
  const sibling = await enroll(installation, page, group, "sibling");
  const independent = await enroll(installation, page, other, "other");
  const authorizations = await app.authorizations(group.id);
  const revoked = await fetch(
    `${installation.url}/api/management/v1/access-groups/${group.id}/authorizations/${authorizations[0]?.id}`,
    { method: "DELETE", headers: app.headers },
  );
  expect(revoked.status).toBe(200);
  const denied = await installation
    .launch(["consumer", "search", ...first.flags, "--json"])
    .result();
  expect(denied.code).toBe(1);
  expect(denied.stderr).toContain("consumer login");
  const allowed = await installation
    .launch(["consumer", "search", ...sibling.flags, "--json"])
    .result();
  expect(allowed.code, allowed.stderr).toBe(0);
  const reset = await fetch(
    `${installation.url}/api/management/v1/access-groups/${group.id}/access/reset`,
    {
      method: "POST",
      headers: app.headers,
      body: JSON.stringify({
        currentPassword: password,
        revision: group.revision,
        generation: group.generation,
      }),
    },
  );
  expect(reset.status).toBe(200);
  const resetDenied = await installation
    .launch(["consumer", "search", ...sibling.flags, "--json"])
    .result();
  expect(resetDenied.code).toBe(1);
  expect(resetDenied.stderr).toContain("consumer login");
  const unaffected = await installation
    .launch(["consumer", "search", ...independent.flags, "--json"])
    .result();
  expect(unaffected.code, unaffected.stderr).toBe(0);
});

for (const days of [31, 366]) {
  test(`consumer credentials expired after ${days} days require explicit enrollment`, async ({
    installation,
    page,
  }) => {
    const app = await consumerInstallation(installation);
    const group = await app.group("Expired clients");
    const consumer = await enroll(installation, page, group);
    let elapsed = 0;
    if (days === 366) {
      test.setTimeout(60000);
      while (elapsed < 348) {
        await installation.advanceClock(29 * 86400000);
        elapsed += 29;
        const continued = await installation
          .launch(["consumer", "search", ...consumer.flags, "--json"])
          .result();
        expect(continued.code, continued.stderr).toBe(0);
      }
    }
    await installation.advanceClock((days - elapsed) * 86400000);
    const result = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("consumer login");
    expect(result.stdout).not.toContain("authorizationUrl");
  });
}

test("offline logout erases local custody and honestly reports unconfirmed remote revocation", async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation);
  const group = await app.group("Offline logout");
  const consumer = await enroll(installation, page, group);
  await app.server.stop();
  const result = await installation
    .launch(["consumer", "logout", ...consumer.flags, "--json"])
    .result();
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("Local consumer profile erased");
  expect(result.stderr).toContain("remote revocation is unconfirmed");
  await expect(stat(join(consumer.directory, "bot.json"))).rejects.toThrow();
});

for (const substitution of [
  "resource",
  "issuer",
  "endpoint",
  "installationId",
] as const) {
  test(`changed ${substitution} metadata fails before credential disclosure`, async ({
    installation,
    page,
  }) => {
    const gateway = await consumerGateway(installation.url);
    try {
      const app = await consumerInstallation(installation, gateway.origin);
      const group = await app.group("Pinned target");
      const consumer = await enroll(installation, page, group);
      const before = gateway.requests.length;
      if (substitution === "resource") {
        gateway.controls.resource = `${gateway.origin}/mcp`;
      }
      if (substitution === "issuer") {
        gateway.controls.issuer = `${gateway.origin}/other-issuer`;
      }
      if (substitution === "endpoint") {
        gateway.controls.endpoint = `${gateway.origin}/foreign-token`;
      }
      if (substitution === "installationId") {
        gateway.controls.installationId =
          "00000000-0000-4000-8000-000000000001";
      }
      const result = await installation
        .launch(["consumer", "search", ...consumer.flags, "--json"])
        .result();
      expect(result.code).toBe(1);
      expect(
        gateway.requests.slice(before).every((request) => {
          return (
            request.authorization === undefined && request.grantType === null
          );
        }),
      ).toBe(true);
    } finally {
      await gateway.close();
    }
  });
}

test("consumer profile permissions links and substituted URLs are rejected before credentials leave", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Private custody");
    const consumer = await enroll(installation, page, group);
    const path = join(consumer.directory, "bot.json");
    const saved = await readFile(path, "utf8");
    const before = gateway.requests.length;
    await chmod(path, 0o644);
    const insecure = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(insecure.code).toBe(1);
    await chmod(path, 0o600);
    const mismatch = await installation
      .launch([
        "consumer",
        "search",
        ...consumer.flags,
        "--resource",
        `${gateway.origin}/mcp/00000000-0000-4000-8000-000000000001`,
        "--json",
      ])
      .result();
    expect(mismatch.code).toBe(1);
    const alias = join(installation.directory, "consumer-link");
    await symlink(consumer.directory, alias);
    const linked = await installation
      .launch([
        "consumer",
        "search",
        "--consumer-dir",
        alias,
        "--profile",
        "bot",
        "--json",
      ])
      .result();
    expect(linked.code).toBe(1);
    const substitute = JSON.parse(saved);
    substitute.resource =
      "https://example.invalid/mcp/00000000-0000-4000-8000-000000000001";
    await writeFile(path, JSON.stringify(substitute));
    const corrupt = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(corrupt.code).toBe(1);
    expect(gateway.requests).toHaveLength(before);
    await writeFile(path, saved);
    const retained = join(consumer.directory, "retained-profile");
    await rename(path, retained);
    await symlink(retained, path);
    const linkedFile = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(linkedFile.code).toBe(1);
    await unlink(path);
    await link(retained, path);
    const hardLinkedFile = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(hardLinkedFile.code).toBe(1);
    await unlink(path);
    await rename(retained, path);
    await chmod(consumer.directory, 0o755);
    const publicDirectory = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(publicDirectory.code).toBe(1);
    await chmod(consumer.directory, 0o700);
    const parentAlias = join(installation.directory, "parent-alias");
    await symlink(installation.directory, parentAlias);
    const linkedParent = await installation
      .launch([
        "consumer",
        "search",
        "--consumer-dir",
        join(parentAlias, "consumer-profiles"),
        "--profile",
        "bot",
        "--json",
      ])
      .result();
    expect(linkedParent.code).toBe(1);
    expect(gateway.requests).toHaveLength(before);
  } finally {
    await gateway.close();
  }
});

test("callback rejects wrong path state issuer resource duplicate parameters and consumed callback replay", async ({
  installation,
  page,
}, testInfo) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Callback clients");
    const command = installation.launch([
      "consumer",
      "login",
      "--resource",
      group.resource,
      "--consumer-dir",
      join(installation.directory, "callbacks"),
      "--dev-consumer-oauth",
      "--no-browser",
      "--json",
    ]);
    await expect.poll(() => command.output().stdout).not.toBe("");
    const handoff = JSON.parse(command.output().stdout.split("\n")[0] ?? "{}");
    const authorization = new URL(handoff.authorizationUrl);
    const callback = new URL(
      authorization.searchParams.get("redirect_uri") ?? "",
    );
    callback.search = new URLSearchParams({
      state: authorization.searchParams.get("state") ?? "",
      iss: `${gateway.origin}/oauth`,
      code: "untrusted-code-secret-canary",
    }).toString();
    const mutations = [
      (url: URL) => {
        url.pathname = "/wrong-path";
      },
      (url: URL) => {
        url.searchParams.set("state", "wrong-state");
      },
      (url: URL) => {
        url.searchParams.set("iss", `${gateway.origin}/wrong-issuer`);
      },
      (url: URL) => {
        url.searchParams.set("resource", `${gateway.origin}/mcp/other`);
      },
      (url: URL) => {
        url.searchParams.append("state", "duplicate");
      },
    ];
    for (const mutate of mutations) {
      const wrong = new URL(callback);
      mutate(wrong);
      const response = await fetch(wrong);
      expect(response.status).toBe(400);
      const responseText = await response.text();
      expect(responseText).not.toContain("untrusted-code-secret-canary");
    }
    const foreignHost = await new Promise<Response>((resolve, reject) => {
      const request = httpRequest(
        callback,
        { headers: { Host: "foreign.example" } },
        (response) => {
          readHttpResponse(response).then(resolve, reject);
        },
      );
      request.on("error", reject);
      request.end();
    });
    expect(foreignHost.status).toBe(400);
    expect(
      gateway.requests.filter((request) => request.path === "/oauth/token"),
    ).toHaveLength(0);
    await page.goto(authorization.href);
    await page
      .getByLabel("Enrollment Password", { exact: true })
      .fill(group.password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Authorize client", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("consumer-consent-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("consumer-consent-mobile.png"),
      fullPage: true,
    });
    gateway.controls.holdToken = true;
    await page
      .getByRole("button", { name: "Authorize client", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Client authorized" }),
    ).toBeVisible();
    await expect.poll(() => gateway.held.length).toBe(1);
    const replay = await fetch(page.url());
    expect(replay.status).toBe(400);
    gateway.release();
    const result = await command.result();
    expect(result.code, result.stderr).toBe(0);
    expect(
      gateway.requests.filter((request) => request.path === "/oauth/token"),
    ).toHaveLength(1);
    expect(result.stdout + result.stderr).not.toContain(
      "untrusted-code-secret-canary",
    );
  } finally {
    await gateway.close();
  }
});

test("a consumer crash during rotation cannot resurrect old refresh credentials", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Crashed bot");
    const consumer = await enroll(installation, page, group);
    await installation.advanceClock(301000);
    gateway.controls.holdToken = true;
    const command = installation.launch([
      "consumer",
      "search",
      ...consumer.flags,
      "--json",
    ]);
    await expect.poll(() => gateway.held.length).toBe(1);
    await command.stop("SIGKILL");
    gateway.release();
    const savedText = await readFile(
      join(consumer.directory, "bot.json"),
      "utf8",
    );
    const saved = JSON.parse(savedText);
    expect(saved.tokens).toBeUndefined();
    // Explicit operator cleanup of the documented crashed-process lock artifact.
    await unlink(join(consumer.directory, ".bot.lock"));
    const again = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(again.code).toBe(1);
    expect(again.stderr).toContain("consumer login");
    expect(
      gateway.requests.filter(
        (request) => request.grantType === "refresh_token",
      ),
    ).toHaveLength(1);
  } finally {
    await gateway.close();
  }
});

test("failed refresh persistence reports uncertainty and cannot reuse the old token", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  let directory: string | undefined;
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Storage failure");
    const consumer = await enroll(installation, page, group);
    directory = consumer.directory;
    await installation.advanceClock(301000);
    gateway.controls.holdToken = true;
    const command = installation.launch([
      "consumer",
      "search",
      ...consumer.flags,
      "--json",
    ]);
    await expect.poll(() => gateway.held.length).toBe(1);
    await chmod(consumer.directory, 0o500);
    gateway.release();
    const result = await command.result();
    await chmod(consumer.directory, 0o700);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("CONSUMER_REFRESH_UNCERTAIN");
    expect(result.stderr).toContain("consumer logout/login");
    await rm(join(consumer.directory, ".bot.lock"), { force: true });
    const again = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(again.code).toBe(1);
    expect(
      gateway.requests.filter(
        (request) => request.grantType === "refresh_token",
      ),
    ).toHaveLength(1);
  } finally {
    if (directory) {
      await chmod(directory, 0o700);
    }
    await gateway.close();
  }
});

test("consumer CLI keeps normal TLS validation and authorizes through an explicitly trusted HTTPS proxy", async ({
  installation,
  browser,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const proxy = await createTlsProxy(
    installation.directory,
    installation.url,
    "localhost",
  );
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    const server = installation.serve(["--origin", proxy.origin]);
    await server.ready();
    const login = await proxy.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: browserHeaders(proxy.origin),
      body: JSON.stringify({ email: identifier, password }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const headers = browserHeaders(proxy.origin, cookie);
    const created = await proxy.request("/api/management/v1/access-groups", {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "TLS clients" }),
    });
    expect(created.status).toBe(200);
    const saved = await created.json();
    const reveal = await proxy.request(
      `/api/management/v1/access-groups/${saved.id}/enrollment/reveal`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ currentPassword: password }),
      },
    );
    expect(reveal.status).toBe(200);
    const secret = await reveal.json();
    const group = {
      resource: `${proxy.origin}/mcp/${saved.id}`,
      password: secret.enrollmentPassword,
    };
    const before = proxy.observations.length;
    const untrusted = await installation
      .launch([
        "consumer",
        "login",
        "--resource",
        group.resource,
        "--consumer-dir",
        join(installation.directory, "untrusted"),
        "--no-browser",
        "--json",
      ])
      .result();
    expect(untrusted.code).toBe(1);
    expect(proxy.observations).toHaveLength(before);
    const page = await context.newPage();
    const environment = { NODE_EXTRA_CA_CERTS: proxy.certPath };
    const consumer = await enroll(
      installation,
      page,
      group,
      "tls",
      0,
      environment,
    );
    const result = await installation
      .launch(
        ["consumer", "search", ...consumer.flags, "--json"],
        false,
        undefined,
        environment,
      )
      .result();
    expect(result.code, result.stderr).toBe(0);
    expect(
      proxy.observations.some((observation) => observation.authorized),
    ).toBe(true);
  } finally {
    await context.close();
    await proxy.close();
  }
});

test("authenticated consumer redirects are refused without following or repeating the request", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Redirect clients");
    const consumer = await enroll(installation, page, group);
    gateway.controls.redirect = `${gateway.origin}/credential-capture`;
    const before = gateway.requests.length;
    const result = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(result.code).toBe(1);
    const traffic = gateway.requests.slice(before);
    expect(
      traffic.filter((request) => request.authorization !== undefined),
    ).toHaveLength(1);
    expect(
      traffic.some((request) => request.path === "/credential-capture"),
    ).toBe(false);
    expect(traffic.some((request) => request.grantType !== null)).toBe(false);
  } finally {
    await gateway.close();
  }
});

test("unsupported token types fail before profile persistence or Bearer use", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Unsupported token");
    gateway.controls.tokenType = "MAC";
    const consumer = await enroll(installation, page, group, "unsupported", 1);
    expect(consumer.result.stderr).toContain("CONSUMER_REENROLL_REQUIRED");
    const savedText = await readFile(
      join(consumer.directory, "unsupported.json"),
      "utf8",
    );
    const saved = JSON.parse(savedText);
    expect(saved.tokens).toBeUndefined();
    const result = await installation
      .launch(["consumer", "search", ...consumer.flags, "--json"])
      .result();
    expect(result.code).toBe(1);
    expect(
      gateway.requests.filter((request) => request.authorization !== undefined),
    ).toHaveLength(0);
    expect(
      gateway.requests.filter((request) => request.path === "/oauth/token"),
    ).toHaveLength(1);
  } finally {
    await gateway.close();
  }
});

test("browser cancellation completes once with safe enrollment-denied guidance and no code exchange", async ({
  installation,
  page,
}) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Cancelled clients");
    const command = installation.launch([
      "consumer",
      "login",
      "--resource",
      group.resource,
      "--consumer-dir",
      join(installation.directory, "cancelled"),
      "--dev-consumer-oauth",
      "--no-browser",
      "--json",
    ]);
    await expect.poll(() => command.output().stdout).not.toBe("");
    const handoff = JSON.parse(command.output().stdout.split("\n")[0] ?? "{}");
    await page.goto(handoff.authorizationUrl);
    await page
      .getByLabel("Enrollment Password", { exact: true })
      .fill(group.password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page
      .getByRole("button", { name: "Cancel authorization", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Authorization denied" }),
    ).toBeVisible();
    const result = await command.result();
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("CONSUMER_ENROLLMENT_DENIED");
    expect(result.stderr).not.toContain("error_description");
    expect(
      gateway.requests.filter((request) => request.path === "/oauth/token"),
    ).toHaveLength(0);
    const authorizations = await app.authorizations(group.id);
    expect(authorizations).toHaveLength(0);
  } finally {
    await gateway.close();
  }
});

test("logout removes exact profile crash leftovers without erasing another profile or unrelated files", async ({
  installation,
  page,
}) => {
  const app = await consumerInstallation(installation);
  const group = await app.group("Recovered custody");
  const first = await enroll(installation, page, group, "first");
  const sibling = await enroll(installation, page, group, "sibling");
  const firstContents = await readFile(
    join(first.directory, "first.json"),
    "utf8",
  );
  const siblingContents = await readFile(
    join(sibling.directory, "sibling.json"),
    "utf8",
  );
  // Documented private-profile artifacts represent snapshots left by an interrupted rename.
  const firstTemporary = join(first.directory, `.first.${randomUUID()}.tmp`);
  const siblingTemporary = join(
    first.directory,
    `.sibling.${randomUUID()}.tmp`,
  );
  const unrelated = join(first.directory, ".first.notes.tmp");
  await writeFile(firstTemporary, firstContents, { mode: 0o600 });
  await writeFile(siblingTemporary, siblingContents, { mode: 0o600 });
  await writeFile(unrelated, "unrelated operator note", { mode: 0o600 });
  const result = await installation
    .launch(["consumer", "logout", ...first.flags, "--json"])
    .result();
  expect(result.code, result.stderr).toBe(0);
  await expect(stat(firstTemporary)).rejects.toThrow();
  const remainingSibling = await readFile(siblingTemporary, "utf8");
  expect(remainingSibling).toBe(siblingContents);
  const remainingNote = await readFile(unrelated, "utf8");
  expect(remainingNote).toBe("unrelated operator note");
  const continued = await installation
    .launch(["consumer", "search", ...sibling.flags, "--json"])
    .result();
  expect(continued.code, continued.stderr).toBe(0);
});

test("an OS profile write-limit failure is actionable and leaves no temporary copies", async ({
  installation,
}) => {
  const gateway = await consumerGateway(installation.url);
  try {
    const app = await consumerInstallation(installation, gateway.origin);
    const group = await app.group("Interrupted storage");
    gateway.controls.registrationClientId =
      "bounded-fixture-client-" + "x".repeat(1500);
    const directory = join(installation.directory, "write-fault");
    const result = await installation
      .launch(
        [
          "consumer",
          "login",
          "--resource",
          group.resource,
          "--profile",
          "fault",
          "--consumer-dir",
          directory,
          "--dev-consumer-oauth",
          "--no-browser",
          "--json",
        ],
        1,
      )
      .result();
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("CONSUMER_PROFILE_WRITE_LIMIT");
    expect(result.stdout).not.toContain("authorizationUrl");
    const interruptedFiles = await readdir(directory);
    expect(
      interruptedFiles.some(
        (entry) => entry.startsWith(".fault.") && entry.endsWith(".tmp"),
      ),
    ).toBe(false);
    // The operator confirms that the crashed process is gone before clearing its lock.
    await rm(join(directory, ".fault.lock"), { force: true });
    const logout = await installation
      .launch([
        "consumer",
        "logout",
        "--profile",
        "fault",
        "--consumer-dir",
        directory,
        "--json",
      ])
      .result();
    expect(logout.code).toBe(1);
    expect(logout.stderr).toContain("Local consumer profile erased");
    const remaining = await readdir(directory);
    expect(
      remaining.filter(
        (entry) => entry.startsWith(".fault.") && entry.endsWith(".tmp"),
      ),
    ).toEqual([]);
    expect(remaining).not.toContain("fault.json");
  } finally {
    await gateway.close();
  }
});

for (const artifact of ["symlink", "hardlink"] as const) {
  test(`logout refuses unsafe ${artifact} temporary artifacts without touching their targets`, async ({
    installation,
    page,
  }) => {
    const app = await consumerInstallation(installation);
    const group = await app.group("Unsafe custody");
    const consumer = await enroll(installation, page, group);
    const target = join(installation.directory, "operator-private-file");
    await writeFile(target, "operator-private-canary", { mode: 0o600 });
    const temporary = join(consumer.directory, `.bot.${randomUUID()}.tmp`);
    if (artifact === "symlink") {
      await symlink(target, temporary);
    } else {
      await link(target, temporary);
    }
    const result = await installation
      .launch(["consumer", "logout", ...consumer.flags, "--json"])
      .result();
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Local cleanup is incomplete");
    const targetContents = await readFile(target, "utf8");
    expect(targetContents).toBe("operator-private-canary");
    expect(result.stdout + result.stderr).not.toContain(
      "operator-private-canary",
    );
    const retained = await stat(join(consumer.directory, "bot.json"));
    expect(retained.isFile()).toBe(true);
  });
}
