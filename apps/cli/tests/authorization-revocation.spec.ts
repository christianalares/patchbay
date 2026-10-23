import { readFile, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation, initialize } from "./consumer-installation.js";
import { readHttpResponse } from "./http.js";
import { expect, test } from "./installation.js";
import { identifier, issue, password } from "./management.js";
import { upstreamFixture } from "./upstream.js";

async function revocationHarness(
  installation: Parameters<typeof consumerInstallation>[0],
  page: Parameters<Awaited<ReturnType<typeof controlledClient>>["enroll"]>[0],
) {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const client = await controlledClient(installation.url, "Revocable client");
  async function request(path: string, method = "GET", input?: unknown) {
    const response = await fetch(
      `${installation.url}/api/management/v1/${path}`,
      {
        method,
        headers: app.headers,
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      },
    );
    const text = await response.text();
    return {
      status: response.status,
      body: response.headers.get("content-type")?.includes("application/json")
        ? JSON.parse(text)
        : text,
    };
  }
  const created = await request("connections", "POST", {
    name: "Work",
    providerName: "Memories",
    endpoint: upstream.endpoint,
    network: "internal",
    allowPlaintextCredentials: true,
    protocolVersion: "2026-07-28",
    credential: { type: "bearer", secret: "T9-Work-credential-canary" },
  });
  expect(created.status).toBe(200);
  const work = created.body;
  const group = await app.group("Revocation users");
  const granted = await request(
    `access-groups/${group.id}/grants/${work.id}`,
    "PUT",
    {
      revision: group.revision,
      mode: "all",
    },
  );
  expect(granted.status).toBe(200);
  const tokens = await client.enroll(page, group.resource, group.password);
  const [authorization] = await app.authorizations(group.id);
  if (!authorization) {
    throw new Error("The authorized client must be listed");
  }
  async function rpc(
    token: string,
    name: string,
    args: unknown = {},
    resource = group.resource,
  ) {
    const response = await fetch(resource, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const text = await response.text();
    const payload = response.headers
      .get("content-type")
      ?.includes("text/event-stream")
      ? text
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5))
          .join("\n")
      : text;
    return { status: response.status, body: JSON.parse(payload) };
  }
  const searched = await rpc(tokens.access_token, "patchbay.search");
  expect(searched.status).toBe(200);
  const item = searched.body.result.structuredContent.items[0];
  return {
    ...app,
    createGroup: app.group,
    client,
    upstream,
    group,
    tokens,
    authorization,
    request,
    work,
    revoke: (groupId = group.id, authorizationId = authorization.id) => {
      return request(
        `access-groups/${groupId}/authorizations/${authorizationId}`,
        "DELETE",
      );
    },
    call: (
      token = tokens.access_token,
      fingerprint = item.definitionFingerprint,
      resource = group.resource,
    ) => {
      return rpc(
        token,
        "patchbay.call",
        {
          connectionId: work.id,
          toolId: item.toolId,
          definitionFingerprint: fingerprint,
          arguments: { query: "T9-private-argument" },
        },
        resource,
      );
    },
    async close() {
      await client.close();
      await upstream.close();
    },
  };
}

test("Owner revokes one listed authorization while another client still refreshes and invokes", async ({
  installation,
  page,
}) => {
  const h = await revocationHarness(installation, page);
  const sibling = await controlledClient(
    installation.url,
    "Independent client",
  );
  try {
    const other = await sibling.enroll(page, h.group.resource);
    const initial = await h.call();
    expect(initial.body.result).toBeDefined();
    const revoked = await h.revoke();
    expect(revoked.status).toBe(200);
    expect(revoked.body).toEqual({
      revoked: true,
      accessGroupId: h.group.id,
      authorizationId: h.authorization.id,
    });
    const denied = await h.call();
    expect(denied.status).toBe(401);
    const refresh = await h.client.refresh(
      h.tokens.refresh_token,
      h.group.resource,
    );
    expect(refresh.status).toBe(400);
    const continued = await sibling.refresh(
      other.refresh_token,
      h.group.resource,
    );
    expect(continued.status).toBe(200);
    const fresh = await continued.json();
    const initialized = await initialize(h.group.resource, fresh.access_token);
    expect(initialized.status).toBe(200);
    const permitted = await h.call(fresh.access_token);
    expect(permitted.body.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(2);
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toMatchObject([
      { authorization: "Bearer T9-Work-credential-canary" },
      { authorization: "Bearer T9-Work-credential-canary" },
    ]);
    const listed = await h.authorizations(h.group.id);
    expect(listed.find((item) => item.id === h.authorization.id)?.status).toBe(
      "inactive",
    );
    expect(listed.find((item) => item.clientId === sibling.id)?.status).toBe(
      "active",
    );
  } finally {
    await sibling.close();
    await h.close();
  }
});

test("revocation rejects pending codes and every rotated descendant across restart without erasing enrollment proof", async ({
  installation,
  page,
}) => {
  const h = await revocationHarness(installation, page);
  try {
    const rotated = await h.client.refresh(
      h.tokens.refresh_token,
      h.group.resource,
    );
    expect(rotated.status).toBe(200);
    const first = await rotated.json();
    const rotatedAgain = await h.client.refresh(
      first.refresh_token,
      h.group.resource,
    );
    expect(rotatedAgain.status).toBe(200);
    const latest = await rotatedAgain.json();
    const sibling = await h.client.enroll(page, h.group.resource);
    const beforeCode = await h.authorizations(h.group.id);
    const code = await h.client.authorize(page, h.group.resource);
    const afterCode = await h.authorizations(h.group.id);
    const pending = afterCode.find(
      (item) => !beforeCode.some((old) => old.id === item.id),
    );
    if (!pending) {
      throw new Error("Pending code authorization must be listed");
    }
    const codeRevoked = await h.revoke(h.group.id, pending.id);
    expect(codeRevoked.status).toBe(200);
    const exchange = await h.client.exchange(
      code.code,
      code.verifier,
      h.group.resource,
    );
    expect(exchange.status).toBe(400);
    const revoked = await h.revoke();
    expect(revoked.status).toBe(200);
    await h.server.stop();
    const restarted = h.serve();
    await restarted.ready();
    const traffic = h.upstream.calls.length;
    for (const tokens of [h.tokens, first, latest]) {
      const denied = await h.call(tokens.access_token);
      expect(denied.status).toBe(401);
      const refresh = await h.client.refresh(
        tokens.refresh_token,
        h.group.resource,
      );
      expect(refresh.status).toBe(400);
    }
    const staleCode = await h.client.exchange(
      code.code,
      code.verifier,
      h.group.resource,
    );
    expect(staleCode.status).toBe(400);
    expect(h.upstream.calls).toHaveLength(traffic);
    const continued = await h.client.refresh(
      sibling.refresh_token,
      h.group.resource,
    );
    expect(continued.status).toBe(200);
    const fresh = await continued.json();
    const allowed = await h.call(fresh.access_token);
    expect(allowed.body.result).toBeDefined();
    const reenrolled = await h.client.enroll(page, h.group.resource);
    const freshAuthorization = await h.call(reenrolled.access_token);
    expect(freshAuthorization.body.result).toBeDefined();
    const listed = await h.authorizations(h.group.id);
    expect(listed.filter((item) => item.status === "active")).toHaveLength(2);
    expect(listed.every((item) => item.clientId === h.client.id)).toBe(true);
    expect(h.upstream.sideEffects()).toBe(2);
  } finally {
    await h.close();
  }
});

test("revocation requires Owner authority, exact group and authorization IDs, and protected mutations", async ({
  installation,
  page,
}) => {
  const h = await revocationHarness(installation, page);
  try {
    const path = `${installation.url}/api/management/v1/access-groups/${h.group.id}/authorizations/${h.authorization.id}`;
    for (const credential of [
      undefined,
      h.tokens.access_token,
      h.group.password,
    ]) {
      const response = await fetch(path, {
        method: "DELETE",
        headers: {
          Origin: installation.url,
          "Content-Type": "application/json",
          "X-Patchbay-Request": "1",
          ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
        },
      });
      expect(response.status).toBe(401);
      const body = await response.text();
      expect(body).not.toContain(h.authorization.id);
      expect(body).not.toContain(h.group.password);
    }
    for (const changes of [
      { Origin: undefined },
      { Origin: "null" },
      { Origin: "https://foreign.test" },
      { "X-Patchbay-Request": undefined },
      { "Sec-Fetch-Site": "cross-site" },
    ]) {
      const headers = new Headers(h.headers);
      for (const [name, value] of Object.entries(changes)) {
        if (value === undefined) {
          headers.delete(name);
        } else {
          headers.set(name, value);
        }
      }
      const response = await fetch(path, { method: "DELETE", headers });
      expect(response.status).toBe(403);
    }
    const foreignGroup = await h.request("access-groups", "POST", {
      name: "Foreign group",
    });
    expect(foreignGroup.status).toBe(200);
    for (const [groupId, authorizationId, status] of [
      ["not-a-uuid", h.authorization.id, 400],
      [h.group.id, "%00", 400],
      [foreignGroup.body.id, h.authorization.id, 409],
      [h.group.id, "unknown-authorization", 409],
    ] as const) {
      const denied = await h.revoke(groupId, authorizationId);
      expect(denied.status).toBe(status);
    }
    const safeList = await h.request(
      `access-groups/${h.group.id}/authorizations`,
    );
    expect(safeList.body[0].status).toBe("active");
    for (const secret of [
      h.tokens.access_token,
      h.tokens.refresh_token,
      h.group.password,
      "T9-Work-credential-canary",
      "T9-private-argument",
    ]) {
      expect(JSON.stringify(safeList.body)).not.toContain(secret);
    }
    const allowed = await h.call();
    expect(allowed.body.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

test("revocation during final invocation DNS denies the native request after SDK preparation", async ({
  installation,
  page,
}) => {
  const h = await revocationHarness(installation, page);
  const loader = join(installation.directory, "controlled-revocation-dns.mjs");
  const counter = join(installation.directory, "dns-count");
  const hold = join(installation.directory, "dns-hold");
  try {
    const sibling = await h.client.enroll(page, h.group.resource);
    const edited = await h.request(`connections/${h.work.id}`, "PATCH", {
      revision: h.work.revision,
      name: "Work",
      providerName: "Memories",
      endpoint: h.upstream.endpoint.replace(
        "127.0.0.1",
        "patchbay-fixture.test",
      ),
      network: "internal",
      allowPlaintextCredentials: true,
      protocolVersion: "2026-07-28",
      credential: { type: "bearer", secret: "T9-Work-credential-canary" },
    });
    expect(edited.status).toBe(200);
    await h.server.stop();
    await writeFile(counter, "0");
    await writeFile(
      loader,
      `import dns from "node:dns/promises";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout } from "node:timers/promises";
const original = dns.lookup;
dns.lookup = async (hostname, options) => {
  if (hostname !== "patchbay-fixture.test") { return original(hostname, options); }
  const count = Number(readFileSync(${JSON.stringify(counter)}, "utf8")) + 1;
  writeFileSync(${JSON.stringify(counter)}, String(count));
  while (count === 4 && existsSync(${JSON.stringify(hold)})) { await setTimeout(10); }
  return [{ address: "127.0.0.1", family: 4 }];
};
syncBuiltinESMExports();`,
    );
    const server = installation.launch(
      [
        "serve",
        "--data-dir",
        installation.dataDir,
        "--port",
        String(installation.port),
        "--origin",
        installation.url,
        "--dev-consumer-oauth",
      ],
      false,
      undefined,
      { NODE_OPTIONS: `--import ${loader}` },
    );
    await server.ready();
    const probe = await h.request(`connections/${h.work.id}/probe`, "POST");
    expect(probe.status).toBe(200);
    const fingerprint = probe.body.tools[0].fingerprint;
    await writeFile(counter, "0");
    await writeFile(hold, "hold final DNS");
    const pending = h.call(h.tokens.access_token, fingerprint);
    await expect
      .poll(async () => {
        const value = await readFile(counter, "utf8");
        return Number(value);
      })
      .toBe(4);
    const revoked = await h.revoke();
    expect(revoked.status).toBe(200);
    expect(h.upstream.sideEffects()).toBe(0);
    await rm(hold);
    const denied = await pending;
    expect(denied.body.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(denied.body.error?.data.mayHaveExecuted).not.toBe(true);
    expect(h.upstream.sideEffects()).toBe(0);
    const allowed = await h.call(sibling.access_token, fingerprint);
    expect(allowed.body.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await rm(hold, { force: true });
    h.upstream.release();
    await h.close();
  }
});

for (const operation of ["code exchange", "refresh rotation"] as const) {
  test(`concurrent Owner revocation and ${operation} never leave usable descendants or affect a sibling`, async ({
    installation,
    page,
  }) => {
    const h = await revocationHarness(installation, page);
    try {
      for (let iteration = 0; iteration < 3; iteration++) {
        const before = await h.authorizations(h.group.id);
        const approved =
          operation === "code exchange"
            ? await h.client.authorize(page, h.group.resource)
            : await h.client.enroll(page, h.group.resource);
        const listed = await h.authorizations(h.group.id);
        const selected = listed.find(
          (item) => !before.some((old) => old.id === item.id),
        );
        if (!selected) {
          throw new Error("New independent authorization must be listed");
        }
        const issuance =
          "code" in approved
            ? h.client.exchange(
                approved.code,
                approved.verifier,
                h.group.resource,
              )
            : h.client.refresh(approved.refresh_token, h.group.resource);
        const [issued, revoked] = await Promise.all([
          issuance,
          h.revoke(h.group.id, selected.id),
        ]);
        expect(revoked.status).toBe(200);
        expect([200, 400]).toContain(issued.status);
        if (issued.status === 200) {
          const descendants = await issued.json();
          const denied = await h.call(descendants.access_token);
          expect(denied.status).toBe(401);
          const refresh = await h.client.refresh(
            descendants.refresh_token,
            h.group.resource,
          );
          expect(refresh.status).toBe(400);
        }
        if ("access_token" in approved) {
          const denied = await h.call(approved.access_token);
          expect(denied.status).toBe(401);
          const refresh = await h.client.refresh(
            approved.refresh_token,
            h.group.resource,
          );
          expect(refresh.status).toBe(400);
        }
      }
      expect(h.upstream.sideEffects()).toBe(0);
      const rotated = await h.client.refresh(
        h.tokens.refresh_token,
        h.group.resource,
      );
      expect(rotated.status).toBe(200);
      const sibling = await rotated.json();
      const allowed = await h.call(sibling.access_token);
      expect(allowed.body.result).toBeDefined();
      expect(h.upstream.sideEffects()).toBe(1);
    } finally {
      await h.close();
    }
  });
}

for (const phase of ["discovery", "SDK preparation"] as const) {
  test(`revocation during held ${phase} denies later handoff while a sibling still invokes`, async ({
    installation,
    page,
  }) => {
    const h = await revocationHarness(installation, page);
    try {
      const sibling = await h.client.enroll(page, h.group.resource);
      const method = phase === "discovery" ? "tools/list" : "server/discover";
      const before = h.upstream.calls.filter(
        (call) => call.method === method,
      ).length;
      if (phase === "discovery") {
        h.upstream.controls.holdList = true;
      } else {
        h.upstream.controls.holdDiscoverNumber = before + 2;
      }
      const pending = h.call();
      await expect
        .poll(() => {
          return h.upstream.calls.filter((call) => call.method === method)
            .length;
        })
        .toBe(before + (phase === "discovery" ? 1 : 2));
      const revoked = await h.revoke();
      expect(revoked.status).toBe(200);
      expect(h.upstream.sideEffects()).toBe(0);
      h.upstream.controls.holdList = false;
      delete h.upstream.controls.holdDiscoverNumber;
      h.upstream.release();
      const denied = await pending;
      expect(denied.body.error?.data.code).toBe("TOOL_UNAVAILABLE");
      expect(denied.body.error?.data.mayHaveExecuted).not.toBe(true);
      const later = await h.call();
      expect(later.status).toBe(401);
      expect(h.upstream.sideEffects()).toBe(0);
      const allowed = await h.call(sibling.access_token);
      expect(allowed.body.result).toBeDefined();
      expect(h.upstream.sideEffects()).toBe(1);
    } finally {
      h.upstream.release();
      await h.close();
    }
  });
}

test("dispatch-first result may finish once after revocation but later work never invokes", async ({
  installation,
  page,
}) => {
  const h = await revocationHarness(installation, page);
  try {
    const sibling = await h.client.enroll(page, h.group.resource);
    h.upstream.controls.callMode = "hold";
    const pending = h.call();
    await expect.poll(() => h.upstream.sideEffects()).toBe(1);
    const revoked = await h.revoke();
    expect(revoked.status).toBe(200);
    const later = await h.call();
    expect(later.status).toBe(401);
    h.upstream.release();
    const completed = await pending;
    expect(completed.body.result.content).toEqual([
      { type: "text", text: "Selected account result" },
    ]);
    expect(h.upstream.sideEffects()).toBe(1);
    delete h.upstream.controls.callMode;
    const allowed = await h.call(sibling.access_token);
    expect(allowed.body.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(2);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

test("dashboard confirms the exact grant and retains its selection on a failed revoke", async ({
  installation,
  page,
}, testInfo) => {
  const h = await revocationHarness(installation, page);
  try {
    const other = await h.client.enroll(page, h.group.resource);
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Owner identifier", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("link", { name: "Access Groups", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Inspect Revocation users", exact: true })
      .click();
    const selected = page
      .getByRole("listitem")
      .filter({ hasText: h.authorization.id });
    await expect(
      selected.getByRole("button", {
        name: "Revoke authorization",
        exact: true,
      }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("t9-authorizations-desktop.png"),
      fullPage: true,
      animations: "disabled",
    });
    await selected
      .getByRole("button", { name: "Revoke authorization", exact: true })
      .click();
    const confirmation = page.getByRole("alertdialog");
    await expect(confirmation).toContainText(h.authorization.id);
    await expect(confirmation).toContainText(h.client.id);
    await expect(confirmation).toContainText("not verified");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("t9-revoke-mobile.png"),
      fullPage: true,
      animations: "disabled",
    });
    await h.server.stop();
    await confirmation
      .getByRole("button", { name: "Confirm revocation", exact: true })
      .click();
    await expect(confirmation.getByRole("alert")).toBeVisible();
    await expect(confirmation).toContainText(h.authorization.id);
    const restarted = h.serve();
    await restarted.ready();
    const submitted = page.waitForRequest((request) => {
      return (
        request.url().includes("/_serverFn/") && request.method() === "POST"
      );
    });
    await confirmation
      .getByRole("button", { name: "Confirm revocation", exact: true })
      .click();
    const startRequest = await submitted;
    await expect(confirmation).toHaveCount(0);
    await expect(
      selected.getByRole("button", {
        name: "Revoke authorization",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(selected).toContainText("inactive");
    const denied = await h.call();
    expect(denied.status).toBe(401);
    const allowed = await h.call(other.access_token);
    expect(allowed.body.result).toBeDefined();
    const oldRefresh = await h.client.refresh(
      h.tokens.refresh_token,
      h.group.resource,
    );
    expect(oldRefresh.status).toBe(400);
    const replay = await fetch(startRequest.url(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: installation.url,
        "X-Patchbay-Request": "1",
      },
      body: startRequest.postData() ?? "",
    });
    const replayBody = await replay.text();
    expect(replayBody).toContain("UNAUTHORIZED");
    const csrf = await fetch(startRequest.url(), {
      method: "POST",
      headers: { ...h.headers, Origin: "https://foreign.test" },
      body: startRequest.postData() ?? "",
    });
    const csrfBody = await csrf.text();
    expect(csrf.status).toBe(403);
    expect(csrfBody.toLowerCase()).toContain("forbidden");
    const management = await issue(installation.url, h.cookie);
    const bearer = await fetch(startRequest.url(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: installation.url,
        "X-Patchbay-Request": "1",
        Authorization: `Bearer ${management.token}`,
      },
      body: startRequest.postData() ?? "",
    });
    const bearerBody = await bearer.text();
    expect(bearerBody).toContain("FORBIDDEN");
    for (const secret of [
      h.tokens.access_token,
      other.refresh_token,
      h.group.password,
      "T9-Work-credential-canary",
      "T9-private-argument",
    ]) {
      expect(replayBody).not.toContain(secret);
    }
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

test("online and explicit-target management CLI revoke only the selected same-client grant", async ({
  installation,
  page,
}) => {
  const h = await revocationHarness(installation, page);
  try {
    const other = await h.client.enroll(page, h.group.resource);
    const credential = await issue(installation.url, h.cookie);
    const directory = join(installation.directory, "management-cli");
    const login = await installation
      .launch(
        [
          "auth",
          "login",
          "--url",
          installation.url,
          "--profile",
          "local",
          "--cli-dir",
          directory,
          "--token-stdin",
          "--json",
        ],
        false,
        credential.token,
      )
      .result();
    expect(login.code).toBe(0);
    const profile = ["--profile", "local", "--cli-dir", directory];
    const remote = ["--url", installation.url];
    const environment = { PATCHBAY_MANAGEMENT_TOKEN: credential.token };
    async function command(operation: string, target: string[], id?: string) {
      return installation
        .launch(
          [
            "access-group",
            operation,
            ...target,
            "--id",
            h.group.id,
            ...(id === undefined ? [] : ["--authorization-id", id]),
            "--json",
          ],
          false,
          undefined,
          target === remote ? environment : {},
        )
        .result();
    }
    const listed = await command("authorizations", profile);
    expect(listed.code).toBe(0);
    expect(JSON.parse(listed.stdout)).toHaveLength(2);
    const revoked = await command(
      "revoke-authorization",
      remote,
      h.authorization.id,
    );
    expect(revoked.code).toBe(0);
    expect(JSON.parse(revoked.stdout)).toEqual({
      revoked: true,
      accessGroupId: h.group.id,
      authorizationId: h.authorization.id,
    });
    const repeated = await command(
      "revoke-authorization",
      profile,
      h.authorization.id,
    );
    expect(repeated.code).toBe(0);
    const denied = await h.call();
    expect(denied.status).toBe(401);
    const refreshed = await h.client.refresh(
      other.refresh_token,
      h.group.resource,
    );
    expect(refreshed.status).toBe(200);
    const fresh = await refreshed.json();
    const allowed = await h.call(fresh.access_token);
    expect(allowed.body.result).toBeDefined();
    const invalid = await command(
      "revoke-authorization",
      remote,
      "unknown-authorization",
    );
    expect(invalid.code).toBe(1);
    expect(JSON.parse(invalid.stderr).error).toMatchObject({
      code: "CLIENT_AUTHORIZATION_UNAVAILABLE",
    });
    expect(invalid.stderr).toContain("authorizations");
    const after = await command("authorizations", remote);
    expect(JSON.parse(after.stdout)).toEqual(
      await h.authorizations(h.group.id),
    );
    const remaining = JSON.parse(after.stdout).find(
      (item: { status: string }) => item.status === "active",
    );
    const profileRevoked = await command(
      "revoke-authorization",
      profile,
      remaining.id,
    );
    expect(profileRevoked.code).toBe(0);
    const profileDenied = await h.call(fresh.access_token);
    expect(profileDenied.status).toBe(401);
    for (const secret of [
      credential.token,
      h.tokens.access_token,
      other.refresh_token,
      h.group.password,
      "T9-Work-credential-canary",
    ]) {
      expect(
        listed.stdout + revoked.stdout + invalid.stderr + after.stdout,
      ).not.toContain(secret);
    }
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await h.close();
  }
});

for (const operation of ["code exchange", "refresh"] as const) {
  test(`a ${operation} begun before revocation cannot issue after its held request body completes`, async ({
    installation,
    page,
  }) => {
    const h = await revocationHarness(installation, page);
    let outgoing: ReturnType<typeof httpRequest> | undefined;
    try {
      let authorizationId = h.authorization.id;
      let input = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: h.client.id,
        refresh_token: h.tokens.refresh_token,
        resource: h.group.resource,
      });
      if (operation === "code exchange") {
        const before = await h.authorizations(h.group.id);
        const code = await h.client.authorize(page, h.group.resource);
        const after = await h.authorizations(h.group.id);
        const selected = after.find(
          (item) => !before.some((old) => old.id === item.id),
        );
        if (!selected) {
          throw new Error("Code authorization must be listed");
        }
        authorizationId = selected.id;
        input = new URLSearchParams({
          grant_type: "authorization_code",
          client_id: h.client.id,
          code: code.code,
          code_verifier: code.verifier,
          redirect_uri: h.client.redirect,
          resource: h.group.resource,
        });
      }
      const encoded = input.toString();
      const pending = new Promise<Response>((resolve, reject) => {
        outgoing = httpRequest(
          `${installation.url}/oauth/token`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "Content-Length": Buffer.byteLength(encoded),
            },
            timeout: 10_000,
          },
          (incoming) => {
            readHttpResponse(incoming).then(resolve, reject);
          },
        );
        outgoing.on("error", reject);
        outgoing.write(encoded.slice(0, -1));
      });
      const revoked = await h.revoke(h.group.id, authorizationId);
      expect(revoked.status).toBe(200);
      outgoing?.end(encoded.slice(-1));
      const response = await pending;
      expect(response.status).toBe(400);
      const error = await response.json();
      expect(error.error).toBe("invalid_grant");
      expect(h.upstream.sideEffects()).toBe(0);
    } finally {
      outgoing?.destroy();
      await h.close();
    }
  });
}

test("management credential revocation and Owner recovery preserve exact consumer revocation and other groups", async ({
  installation,
  page,
}) => {
  const h = await revocationHarness(installation, page);
  try {
    const sibling = await h.client.enroll(page, h.group.resource);
    const otherGroup = await h.createGroup("Other group");
    const granted = await h.request(
      `access-groups/${otherGroup.id}/grants/${h.work.id}`,
      "PUT",
      { revision: otherGroup.revision, mode: "all" },
    );
    expect(granted.status).toBe(200);
    const other = await h.client.enroll(
      page,
      otherGroup.resource,
      otherGroup.password,
    );
    const management = await issue(installation.url, h.cookie);
    const removed = await h.request(
      `credentials/${management.credential.id}/revoke`,
      "POST",
    );
    expect(removed.status).toBe(200);
    const stillAllowed = await h.call();
    expect(stillAllowed.body.result).toBeDefined();
    const revoked = await h.revoke();
    expect(revoked.status).toBe(200);
    await h.server.stop();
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
        "T9-recovered-owner-password",
      )
      .result();
    expect(recovered.code).toBe(0);
    const server = h.serve();
    await server.ready();
    const denied = await h.call();
    expect(denied.status).toBe(401);
    const oldRefresh = await h.client.refresh(
      h.tokens.refresh_token,
      h.group.resource,
    );
    expect(oldRefresh.status).toBe(400);
    for (const [tokens, group] of [
      [sibling, h.group],
      [other, otherGroup],
    ] as const) {
      const response = await h.client.refresh(
        tokens.refresh_token,
        group.resource,
      );
      expect(response.status).toBe(200);
      const fresh = await response.json();
      const initialized = await initialize(group.resource, fresh.access_token);
      expect(initialized.status).toBe(200);
      const allowed = await h.call(
        fresh.access_token,
        undefined,
        group.resource,
      );
      expect(allowed.body.result).toBeDefined();
    }
    expect(h.upstream.sideEffects()).toBe(3);
    const oldOwner = await h.request(
      `access-groups/${h.group.id}/authorizations`,
    );
    expect(oldOwner.status).toBe(401);
    await server.stop();
    const logs = await server.result();
    for (const secret of [
      management.token,
      h.tokens.access_token,
      other.refresh_token,
      h.group.password,
      otherGroup.password,
      "T9-Work-credential-canary",
      "T9-private-argument",
      "Selected account result",
    ]) {
      expect(logs.stdout + logs.stderr).not.toContain(secret);
    }
  } finally {
    await h.close();
  }
});
