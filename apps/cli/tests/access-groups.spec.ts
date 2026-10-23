import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { expect, test } from "./installation.js";
import {
  browserHeaders,
  identifier,
  issue,
  login,
  password,
} from "./management.js";
import { upstreamFixture } from "./upstream.js";

test("an Owner creates and inspects an Access Group without exposing enrollment authority", async ({
  installation,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const credential = await issue(installation.url, cookie);
  const headers = {
    Authorization: `Bearer ${credential.token}`,
    "Content-Type": "application/json",
  };
  const endpoint = `${installation.url}/api/management/v1/access-groups`;
  const created = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "Work clients" }),
  });
  expect(created.status).toBe(200);
  const group = await created.json();
  expect(group).toEqual({
    id: expect.stringMatching(/^[a-f0-9-]{36}$/),
    name: "Work clients",
    generation: 1,
    revision: 1,
    grants: [],
  });
  const inspected = await fetch(`${endpoint}/${group.id}`, { headers });
  expect(inspected.status).toBe(200);
  const inspectedBody = await inspected.json();
  expect(inspectedBody).toEqual(group);
  const listed = await fetch(endpoint, { headers });
  expect(listed.status).toBe(200);
  const listedBody = await listed.json();
  expect(listedBody).toEqual([group]);
});

test("Owner recovery preserves group policies while invalid management authority cannot change them or contact providers", async ({
  installation,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const credential = await issue(installation.url, cookie);
  const headers = {
    Authorization: `Bearer ${credential.token}`,
    "Content-Type": "application/json",
  };
  const base = `${installation.url}/api/management/v1`;
  async function request(path: string, method = "GET", input?: unknown) {
    const response = await fetch(`${base}/${path}`, {
      method,
      headers,
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    expect(response.status).toBe(200);
    return response.json();
  }
  const fixture = await upstreamFixture();
  try {
    const connection = await request("connections", "POST", {
      name: "Preserved shared account",
      providerName: "Memories",
      endpoint: fixture.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: { type: "bearer", secret: "group-recovery-secret-canary" },
    });
    const created = await request("access-groups", "POST", {
      name: "Preserved group",
    });
    const group = await request(
      `access-groups/${created.id}/grants/${connection.id}`,
      "PUT",
      { revision: 1, mode: "all" },
    );
    for (const proof of [
      {},
      { Authorization: "Bearer consumer-token-canary" },
      { Authorization: `Bearer pb_manage_${"0".repeat(32)}.${"A".repeat(43)}` },
    ]) {
      for (const [path, method, input] of [
        ["access-groups", "GET", undefined],
        ["access-groups", "POST", { name: "Unauthorized group" }],
        [`access-groups/${group.id}`, "GET", undefined],
        [
          `access-groups/${group.id}`,
          "PATCH",
          { name: "Unauthorized rename", revision: group.revision },
        ],
        [`access-groups/${group.id}`, "DELETE", { revision: group.revision }],
        [
          `access-groups/${group.id}/grants/${connection.id}`,
          "PUT",
          { revision: group.revision, mode: "all" },
        ],
        [
          `access-groups/${group.id}/grants/${connection.id}`,
          "DELETE",
          { revision: group.revision },
        ],
      ] as const) {
        const rejected = await fetch(`${base}/${path}`, {
          method,
          headers: { ...browserHeaders(installation.url), ...proof },
          ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        });
        expect(rejected.status).toBe(401);
        const body = await rejected.text();
        expect(body).toContain("UNAUTHORIZED");
        expect(body).not.toContain("Preserved group");
      }
    }
    const unchanged = await request(`access-groups/${group.id}`);
    expect(unchanged).toEqual(group);
    expect(fixture.calls).toEqual([]);
    await server.stop();
    const replacementPassword = "replacement-owner-groups-canary";
    const recovered = await installation
      .launch(
        [
          "owner",
          "recover",
          "--data-dir",
          installation.dataDir,
          "--yes",
          "--password-stdin",
          "--json",
        ],
        false,
        replacementPassword,
      )
      .result();
    expect(recovered.code, recovered.stderr).toBe(0);
    const restarted = installation.serve(["--origin", installation.url]);
    await restarted.ready();
    for (const proof of [
      { Cookie: cookie },
      { Authorization: `Bearer ${credential.token}` },
    ]) {
      const rejected = await fetch(`${base}/access-groups/${group.id}`, {
        headers: proof,
      });
      expect(rejected.status).toBe(401);
    }
    const loggedIn = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({
        email: identifier,
        password: replacementPassword,
      }),
    });
    expect(loggedIn.status).toBe(200);
    const freshCookie = loggedIn.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const inspected = await fetch(`${base}/access-groups/${group.id}`, {
      headers: { Cookie: freshCookie },
    });
    const preserved = await inspected.json();
    expect(preserved).toEqual(group);
    const probed = await fetch(`${base}/connections/${connection.id}/probe`, {
      method: "POST",
      headers: browserHeaders(installation.url, freshCookie),
      body: "{}",
    });
    expect(probed.status).toBe(200);
    expect(
      fixture.calls.some(
        (call) => call.authorization === "Bearer group-recovery-secret-canary",
      ),
    ).toBe(true);
  } finally {
    await fixture.close();
  }
});

test("global Connection removal updates every referencing policy and invalidates stale group writes", async ({
  installation,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const credential = await issue(installation.url, cookie);
  const headers = {
    Authorization: `Bearer ${credential.token}`,
    "Content-Type": "application/json",
  };
  const base = `${installation.url}/api/management/v1`;
  async function request(path: string, method = "GET", input?: unknown) {
    const response = await fetch(`${base}/${path}`, {
      method,
      headers,
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    expect(response.status).toBe(200);
    return response.json();
  }
  const connection = await request("connections", "POST", {
    name: "Deleted shared",
    providerName: "Memories",
    endpoint: "http://127.0.0.1:9999/mcp",
    network: "internal",
    allowPlaintextCredentials: false,
    protocolVersion: "2026-07-28",
    credential: { type: "none" },
  });
  const policies = [];
  for (const name of ["Laptop", "Automation"]) {
    const group = await request("access-groups", "POST", { name });
    const granted = await request(
      `access-groups/${group.id}/grants/${connection.id}`,
      "PUT",
      { revision: 1, mode: "all" },
    );
    policies.push(granted);
  }
  const untouched = await request("access-groups", "POST", {
    name: "Unrelated",
  });
  await request(`connections/${connection.id}`, "DELETE", {
    revision: connection.revision,
  });
  for (const group of policies) {
    const saved = await request(`access-groups/${group.id}`);
    expect(saved).toEqual({
      ...group,
      grants: [],
      revision: group.revision + 1,
    });
    const stale = await fetch(`${base}/access-groups/${group.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ revision: group.revision, name: "Stale policy" }),
    });
    expect(stale.status).toBe(409);
  }
  const unrelated = await request(`access-groups/${untouched.id}`);
  expect(unrelated).toEqual(untouched);
});

test("dashboard manages saved grants and retains a failed rename, while Start mutations require a browser Owner", async ({
  installation,
  page,
}, testInfo) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const credential = await issue(installation.url, cookie);
  const headers = {
    Authorization: `Bearer ${credential.token}`,
    "Content-Type": "application/json",
  };
  const base = `${installation.url}/api/management/v1`;
  const fixture = await upstreamFixture();
  try {
    const createdConnection = await fetch(`${base}/connections`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Shared Work",
        providerName: "Memories",
        endpoint: fixture.endpoint,
        network: "internal",
        allowPlaintextCredentials: false,
        protocolVersion: "2026-07-28",
        credential: { type: "none" },
      }),
    });
    expect(createdConnection.status).toBe(200);
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Owner identifier", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("link", { name: "Access Groups", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Access Groups", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Create Access Group", exact: true })
      .click();
    await page.getByLabel("Access Group name", { exact: true }).fill("Laptop");
    const request = page.waitForRequest(
      (value) =>
        value.url().includes("/_serverFn/") && value.method() === "POST",
    );
    await page
      .getByRole("button", { name: "Save Access Group", exact: true })
      .click();
    const recorded = await request;
    await expect(page.getByRole("dialog")).toBeHidden();
    await page
      .getByRole("button", { name: "Inspect Laptop", exact: true })
      .click();
    await page.getByLabel("Connection to grant", { exact: true }).click();
    await page
      .getByRole("option", { name: "Shared Work · Memories", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Grant All tools", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Remove Shared Work grant",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Connection to grant", { exact: true }),
    ).toHaveCount(0);
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath("t5-groups-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath("t5-groups-mobile.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Remove Shared Work grant", exact: true })
      .click();
    await expect(
      page.getByLabel("Connection to grant", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await page
      .getByLabel("Access Group name", { exact: true })
      .fill("Retained name");
    const listed = await fetch(`${base}/access-groups`, { headers });
    const groups = await listed.json();
    const group = groups[0];
    const changed = await fetch(`${base}/access-groups/${group.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        name: "Concurrent name",
        revision: group.revision,
      }),
    });
    expect(changed.status).toBe(200);
    await page
      .getByRole("button", { name: "Save Access Group", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("changed");
    await expect(
      page.getByLabel("Access Group name", { exact: true }),
    ).toHaveValue("Retained name");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.reload();
    await page
      .getByRole("button", { name: "Inspect Concurrent name", exact: true })
      .click();
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await page
      .getByLabel("Access Group name", { exact: true })
      .fill("Final name");
    await page
      .getByRole("button", { name: "Save Access Group", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await page
      .getByRole("button", { name: "Inspect Final name", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Delete Access Group", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Confirm deletion", exact: true })
      .click();
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect(
      page.getByText("No Access Groups yet", { exact: true }),
    ).toBeVisible();
    for (const proof of [{}, { Authorization: `Bearer ${credential.token}` }]) {
      const denied = await fetch(recorded.url(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: installation.url,
          "X-Patchbay-Request": "1",
          ...proof,
        },
        body: recorded.postData(),
      });
      expect(denied.status).toBe("Authorization" in proof ? 403 : 401);
      const body = await denied.text();
      expect(body).toContain(
        "Authorization" in proof ? "FORBIDDEN" : "UNAUTHORIZED",
      );
    }
    const finalList = await fetch(`${base}/access-groups`, { headers });
    const finalGroups = await finalList.json();
    expect(finalGroups).toEqual([]);
    expect(fixture.calls).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test("authenticated CLI manages Access Groups and grants with structured stale-write guidance", async ({
  installation,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const credential = await issue(installation.url, cookie);
  const cliDir = join(installation.directory, "cli");
  const enrollment = await installation
    .launch(
      [
        "auth",
        "login",
        "--url",
        installation.url,
        "--profile",
        "groups",
        "--cli-dir",
        cliDir,
        "--token-stdin",
        "--json",
      ],
      false,
      credential.token,
    )
    .result();
  expect(enrollment.code, enrollment.stderr).toBe(0);
  async function command(
    operation: string,
    input?: unknown,
    id?: string,
    connectionId?: string,
  ) {
    return installation
      .launch(
        [
          "access-group",
          operation,
          "--profile",
          "groups",
          "--cli-dir",
          cliDir,
          "--json",
          ...(input === undefined ? [] : ["--input-stdin"]),
          ...(id ? ["--id", id] : []),
          ...(connectionId ? ["--connection-id", connectionId] : []),
        ],
        false,
        input === undefined ? undefined : JSON.stringify(input),
      )
      .result();
  }
  const created = await command("create", { name: "CLI clients" });
  expect(created.code, created.stderr).toBe(0);
  const group = JSON.parse(created.stdout);
  const listed = await command("list");
  expect(JSON.parse(listed.stdout)).toEqual([group]);
  const fixture = await upstreamFixture();
  try {
    const response = await fetch(
      `${installation.url}/api/management/v1/connections`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${credential.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "CLI shared",
          providerName: "Memories",
          endpoint: fixture.endpoint,
          network: "internal",
          allowPlaintextCredentials: false,
          protocolVersion: "2026-07-28",
          credential: { type: "none" },
        }),
      },
    );
    expect(response.status).toBe(200);
    const connection = await response.json();
    const granted = await command(
      "grant",
      { revision: 1, mode: "all" },
      group.id,
      connection.id,
    );
    expect(granted.code, granted.stderr).toBe(0);
    expect(JSON.parse(granted.stdout).grants).toEqual([
      { connectionId: connection.id, mode: "all" },
    ]);
    const renamed = await command(
      "rename",
      { name: "CLI renamed", revision: 2 },
      group.id,
    );
    expect(renamed.code, renamed.stderr).toBe(0);
    const stale = await command(
      "remove-grant",
      { revision: 2 },
      group.id,
      connection.id,
    );
    expect(stale.code).toBe(1);
    expect(JSON.parse(stale.stderr)).toMatchObject({
      error: {
        code: "ACCESS_GROUP_CHANGED",
        message: expect.stringContaining("Refresh"),
      },
    });
    const inspected = await command("inspect", undefined, group.id);
    expect(JSON.parse(inspected.stdout)).toEqual(JSON.parse(renamed.stdout));
    const removedGrant = await command(
      "remove-grant",
      { revision: 3 },
      group.id,
      connection.id,
    );
    expect(removedGrant.code, removedGrant.stderr).toBe(0);
    expect(JSON.parse(removedGrant.stdout).grants).toEqual([]);
    const removed = await command("remove", { revision: 4 }, group.id);
    expect(removed.code, removed.stderr).toBe(0);
    const empty = await command("list");
    expect(JSON.parse(empty.stdout)).toEqual([]);
    expect(fixture.calls).toEqual([]);
    expect(
      [
        created,
        listed,
        granted,
        renamed,
        stale,
        inspected,
        removedGrant,
        removed,
        empty,
      ]
        .map((value) => value.stdout + value.stderr)
        .join(" "),
    ).not.toContain(credential.token);
  } finally {
    await fixture.close();
  }
});

test("rename and deletion preserve identity rules and stale writes fail without changing policy", async ({
  installation,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const credential = await issue(installation.url, cookie);
  const headers = {
    Authorization: `Bearer ${credential.token}`,
    "Content-Type": "application/json",
  };
  const endpoint = `${installation.url}/api/management/v1/access-groups`;
  const created = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "Original" }),
  });
  const original = await created.json();
  const renamed = await fetch(`${endpoint}/${original.id}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ name: "Renamed", revision: original.revision }),
  });
  expect(renamed.status).toBe(200);
  const group = await renamed.json();
  expect(group).toEqual({ ...original, name: "Renamed", revision: 2 });
  for (const [path, method, input, code] of [
    [
      original.id,
      "PATCH",
      { name: "Stale", revision: 1 },
      "ACCESS_GROUP_CHANGED",
    ],
    [original.id, "DELETE", { revision: 1 }, "ACCESS_GROUP_CHANGED"],
    [
      `${original.id}/grants/${randomUUID()}`,
      "PUT",
      { revision: 2, mode: "all" },
      "CONNECTION_UNAVAILABLE",
    ],
    [
      `${original.id}/grants/${randomUUID()}`,
      "PUT",
      { revision: 2, mode: "selected" },
      "INPUT_INVALID",
    ],
    [
      original.id,
      "PATCH",
      { name: "Bad revision", revision: 0 },
      "INPUT_INVALID",
    ],
  ] as const) {
    const rejected = await fetch(`${endpoint}/${path}`, {
      method,
      headers,
      body: JSON.stringify(input),
    });
    expect(rejected.status).toBe(code === "INPUT_INVALID" ? 400 : 409);
    const rejection = await rejected.json();
    expect(rejection.error.code).toBe(code);
    const inspected = await fetch(`${endpoint}/${group.id}`, { headers });
    const saved = await inspected.json();
    expect(saved).toEqual(group);
  }
  const races = await Promise.all(
    ["First", "Second"].map(async (name) => {
      const response = await fetch(`${endpoint}/${group.id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ name, revision: 2 }),
      });
      return response.status;
    }),
  );
  expect(races.sort()).toEqual([200, 409]);
  const removed = await fetch(`${endpoint}/${group.id}`, {
    method: "DELETE",
    headers,
    body: JSON.stringify({ revision: 3 }),
  });
  expect(removed.status).toBe(200);
  const missing = await fetch(`${endpoint}/${group.id}`, { headers });
  expect(missing.status).toBe(409);
  const replacement = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "Original" }),
  });
  const fresh = await replacement.json();
  expect(fresh.id).not.toBe(original.id);
  expect(fresh).toMatchObject({ generation: 1, revision: 1, grants: [] });
  const staleGrant = await fetch(
    `${endpoint}/${original.id}/grants/${randomUUID()}`,
    {
      method: "PUT",
      headers,
      body: JSON.stringify({ revision: 3, mode: "all" }),
    },
  );
  expect(staleGrant.status).toBe(409);
  const staleBody = await staleGrant.json();
  expect(staleBody.error.code).toBe("ACCESS_GROUP_UNAVAILABLE");
});

test("shared Connections have independent All tools grants that survive restart", async ({
  installation,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code).toBe(0);
  const server = installation.serve(["--origin", installation.url]);
  await server.ready();
  const cookie = await login(installation.url);
  const credential = await issue(installation.url, cookie);
  const headers = {
    Authorization: `Bearer ${credential.token}`,
    "Content-Type": "application/json",
  };
  const base = `${installation.url}/api/management/v1`;
  async function request(path: string, method = "GET", input?: unknown) {
    const response = await fetch(`${base}/${path}`, {
      method,
      headers,
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    expect(response.status).toBe(200);
    return response.json();
  }
  const fixture = await upstreamFixture();
  try {
    const settings = {
      providerName: "Memories",
      endpoint: fixture.endpoint,
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: { type: "bearer", secret: "shared-connection-canary" },
    };
    const shared = await request("connections", "POST", {
      ...settings,
      name: "Shared Work",
    });
    const privateConnection = await request("connections", "POST", {
      ...settings,
      name: "Private",
    });
    const first = await request("access-groups", "POST", { name: "Laptop" });
    const second = await request("access-groups", "POST", {
      name: "Automation",
    });
    const firstGranted = await request(
      `access-groups/${first.id}/grants/${shared.id}`,
      "PUT",
      { revision: first.revision, mode: "all" },
    );
    const secondGranted = await request(
      `access-groups/${second.id}/grants/${shared.id}`,
      "PUT",
      { revision: second.revision, mode: "all" },
    );
    const secondPolicy = await request(
      `access-groups/${second.id}/grants/${privateConnection.id}`,
      "PUT",
      { revision: secondGranted.revision, mode: "all" },
    );
    expect(firstGranted.grants).toEqual([
      { connectionId: shared.id, mode: "all" },
    ]);
    expect(secondPolicy.grants).toEqual(
      expect.arrayContaining([
        { connectionId: shared.id, mode: "all" },
        { connectionId: privateConnection.id, mode: "all" },
      ]),
    );
    expect(secondPolicy.grants).toHaveLength(2);
    await server.stop();
    const restarted = installation.serve(["--origin", installation.url]);
    await restarted.ready();
    const firstAfterRestart = await request(`access-groups/${first.id}`);
    expect(firstAfterRestart).toEqual(firstGranted);
    const secondAfterRestart = await request(`access-groups/${second.id}`);
    expect(secondAfterRestart).toEqual(secondPolicy);
    const removed = await request(
      `access-groups/${first.id}/grants/${shared.id}`,
      "DELETE",
      { revision: firstGranted.revision },
    );
    expect(removed).toEqual({
      ...firstGranted,
      revision: firstGranted.revision + 1,
      grants: [],
    });
    const secondAfterRemoval = await request(`access-groups/${second.id}`);
    expect(secondAfterRemoval).toEqual(secondPolicy);
    const sharedAfterRemoval = await request(`connections/${shared.id}`);
    expect(sharedAfterRemoval).toEqual({ ...shared, tools: [] });
    await request(`access-groups/${second.id}`, "DELETE", {
      revision: secondPolicy.revision,
    });
    const replacement = await request("access-groups", "POST", {
      name: "Automation",
    });
    expect(replacement.id).not.toBe(second.id);
    expect(replacement.grants).toEqual([]);
    await restarted.stop();
    const restartedAgain = installation.serve(["--origin", installation.url]);
    await restartedAgain.ready();
    const deleted = await fetch(`${base}/access-groups/${second.id}`, {
      headers,
    });
    expect(deleted.status).toBe(409);
    const newPolicy = await request(`access-groups/${replacement.id}`);
    expect(newPolicy).toEqual(replacement);
    const sharedAfterDeletion = await request(`connections/${shared.id}`);
    expect(sharedAfterDeletion).toEqual({ ...shared, tools: [] });
    expect(fixture.calls).toEqual([]);
  } finally {
    await fixture.close();
  }
});
