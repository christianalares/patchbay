import { once } from "node:events";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import { join } from "node:path";
import { tryCatch } from "@patchbay/utils";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation, initialize } from "./consumer-installation.js";
import { readHttpResponse } from "./http.js";
import { expect, test } from "./installation.js";
import { identifier, issue, password } from "./management.js";
import { upstreamFixture } from "./upstream.js";

async function resetHarness(
  installation: Parameters<typeof consumerInstallation>[0],
  page: Parameters<Awaited<ReturnType<typeof controlledClient>>["enroll"]>[0],
) {
  const upstream = await upstreamFixture();
  const app = await consumerInstallation(installation);
  const client = await controlledClient(installation.url, "Reset client");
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
      headers: response.headers,
      body: response.headers.get("content-type")?.includes("application/json")
        ? JSON.parse(text)
        : text,
    };
  }
  const created = await request("connections", "POST", {
    name: "Shared Work",
    providerName: "Memories",
    endpoint: upstream.endpoint,
    network: "internal",
    allowPlaintextCredentials: true,
    protocolVersion: "2026-07-28",
    credential: { type: "bearer", secret: "T10-Connection-canary" },
  });
  expect(created.status).toBe(200);
  const work = created.body;
  async function group(name: string) {
    const saved = await app.group(name);
    const granted = await request(
      `access-groups/${saved.id}/grants/${work.id}`,
      "PUT",
      { revision: saved.revision, mode: "all" },
    );
    expect(granted.status).toBe(200);
    return { ...saved, ...granted.body };
  }
  const selected = await group("Reset users");
  const other = await group("Other users");
  const tokens = await client.enroll(
    page,
    selected.resource,
    selected.password,
  );
  async function rpc(
    token: string,
    name: string,
    args: unknown = {},
    resource = selected.resource,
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
  const searched = await rpc(tokens.access_token, "patchbay.search", {
    connectionId: work.id,
  });
  expect(searched.status).toBe(200);
  const item = searched.body.result.structuredContent.items[0];
  return {
    ...app,
    group: selected,
    other,
    client,
    tokens,
    upstream,
    work,
    request,
    reset: (
      input: unknown = {
        currentPassword: password,
        revision: selected.revision,
        generation: selected.generation,
      },
      id = selected.id,
    ) => {
      return request(`access-groups/${id}/access/reset`, "POST", input);
    },
    call: (
      token = tokens.access_token,
      resource = selected.resource,
      fingerprint = item.definitionFingerprint,
    ) => {
      return rpc(
        token,
        "patchbay.call",
        {
          connectionId: work.id,
          toolId: item.toolId,
          definitionFingerprint: fingerprint,
          arguments: { query: "T10-private-argument" },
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

test("Owner atomically resets a group's password and authority while a shared Connection and other group survive", async ({
  installation,
  page,
}) => {
  const h = await resetHarness(installation, page);
  try {
    const sibling = await h.client.enroll(page, h.group.resource);
    const other = await h.client.enroll(
      page,
      h.other.resource,
      h.other.password,
    );
    const reset = await h.reset();
    expect(reset.status).toBe(200);
    expect(reset.headers.get("cache-control")).toContain("no-store");
    expect(reset.body.enrollmentPassword).toMatch(
      /^pb_enroll_[A-Za-z0-9_-]{43}$/,
    );
    expect(reset.body.enrollmentPassword).not.toBe(h.group.password);
    const inspect = await h.request(`access-groups/${h.group.id}`);
    expect(inspect.body).toEqual({
      ...h.group,
      password: undefined,
      resource: undefined,
      generation: h.group.generation + 1,
      revision: h.group.revision + 1,
    });
    for (const tokens of [h.tokens, sibling]) {
      const denied = await h.call(tokens.access_token);
      expect(denied.status).toBe(401);
      const refresh = await h.client.refresh(
        tokens.refresh_token,
        h.group.resource,
      );
      expect(refresh.status).toBe(400);
    }
    const reenrolled = await h.client.enroll(
      page,
      h.group.resource,
      reset.body.enrollmentPassword,
    );
    const allowed = await h.call(reenrolled.access_token);
    expect(allowed.body.result).toBeDefined();
    const continued = await h.client.refresh(
      other.refresh_token,
      h.other.resource,
    );
    expect(continued.status).toBe(200);
    const fresh = await continued.json();
    const initialized = await initialize(h.other.resource, fresh.access_token);
    expect(initialized.status).toBe(200);
    const otherCall = await h.call(fresh.access_token, h.other.resource);
    expect(otherCall.body.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(2);
  } finally {
    await h.close();
  }
});

test("management CLI preflights private reset output and supports remote and enrolled local-online targets", async ({
  installation,
  page,
}) => {
  const h = await resetHarness(installation, page);
  try {
    const credential = await issue(installation.url, h.cookie);
    const directory = join(installation.directory, "reset-cli");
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
    const output = join(installation.directory, "reset-password");
    const input = JSON.stringify({
      currentPassword: password,
      revision: h.group.revision,
      generation: h.group.generation,
    });
    const args = [
      "access-group",
      "reset-access",
      "--url",
      installation.url,
      "--id",
      h.group.id,
      "--input-stdin",
      "--json",
    ];
    const env = { PATCHBAY_MANAGEMENT_TOKEN: credential.token };
    const missing = await installation.launch(args, false, input, env).result();
    expect(missing.code).toBe(1);
    expect(JSON.parse(missing.stderr).error.code).toBe(
      "SECRET_OUTPUT_REQUIRED",
    );
    await writeFile(output, "keep this file");
    const occupied = await installation
      .launch([...args, "--output", output], false, input, env)
      .result();
    expect(occupied.code).toBe(1);
    expect(JSON.parse(occupied.stderr).error.code).toBe("OUTPUT_UNAVAILABLE");
    const preserved = await h.call();
    expect(preserved.body.result).toBeDefined();
    const occupiedContents = await readFile(output, "utf8");
    expect(occupiedContents).toBe("keep this file");
    await rm(output);
    const reset = await installation
      .launch([...args, "--output", output], false, input, env)
      .result();
    expect(reset.code).toBe(0);
    expect(JSON.parse(reset.stdout)).toEqual({
      accessGroupId: h.group.id,
      reset: true,
      revision: h.group.revision + 1,
      generation: h.group.generation + 1,
    });
    const outputContents = await readFile(output, "utf8");
    const secret = outputContents.trimEnd();
    expect(secret).toMatch(/^pb_enroll_[A-Za-z0-9_-]{43}$/);
    const outputInfo = await stat(output);
    expect(outputInfo.mode & 0o777).toBe(0o600);
    const old = await h.call();
    expect(old.status).toBe(401);
    const fresh = await h.client.enroll(page, h.group.resource, secret);
    const allowed = await h.call(fresh.access_token);
    expect(allowed.body.result).toBeDefined();
    const output2 = join(installation.directory, "local-reset-password");
    const local = await installation
      .launch(
        [
          "access-group",
          "reset-access",
          "--profile",
          "local",
          "--cli-dir",
          directory,
          "--id",
          h.group.id,
          "--input-stdin",
          "--output",
          output2,
          "--json",
        ],
        false,
        JSON.stringify({
          currentPassword: password,
          revision: h.group.revision + 1,
          generation: h.group.generation + 1,
        }),
      )
      .result();
    expect(local.code).toBe(0);
    const localContents = await readFile(output2, "utf8");
    const localSecret = localContents.trimEnd();
    expect(localSecret).not.toBe(secret);
    const denied = await h.call(fresh.access_token);
    expect(denied.status).toBe(401);
    const output3 = join(installation.directory, "revealed-password");
    const reveal = await installation
      .launch(
        [
          "access-group",
          "reveal",
          "--profile",
          "local",
          "--cli-dir",
          directory,
          "--id",
          h.group.id,
          "--input-stdin",
          "--output",
          output3,
          "--json",
        ],
        false,
        JSON.stringify({ currentPassword: password }),
      )
      .result();
    expect(reveal.code).toBe(0);
    const revealedContents = await readFile(output3, "utf8");
    expect(revealedContents.trimEnd()).toBe(localSecret);
    for (const secretValue of [
      secret,
      localSecret,
      h.group.password,
      credential.token,
      password,
    ]) {
      expect(
        reset.stdout +
          reset.stderr +
          local.stdout +
          local.stderr +
          reveal.stdout +
          reveal.stderr,
      ).not.toContain(secretValue);
    }
  } finally {
    await h.close();
  }
});

test("dashboard confirms reset effects, retains a failed Owner password, and reveals only after explicit success", async ({
  installation,
  page,
}, testInfo) => {
  const h = await resetHarness(installation, page);
  try {
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Email", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("link", { name: "Access Groups", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Inspect Reset users", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Reset access", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Reset access",
      exact: true,
    });
    await expect(dialog).toContainText("all Client Authorizations");
    await expect(dialog).toContainText(h.group.name);
    await dialog
      .getByLabel("Current Owner password", { exact: true })
      .fill("wrong-password-canary");
    await dialog
      .getByRole("button", { name: "Confirm reset", exact: true })
      .click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(
      dialog.getByLabel("Current Owner password", { exact: true }),
    ).toHaveValue("wrong-password-canary");
    const before = await h.call();
    expect(before.body.result).toBeDefined();
    await page.screenshot({
      path: testInfo.outputPath("t10-reset-desktop.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("t10-reset-mobile.png"),
      fullPage: true,
      animations: "disabled",
    });
    await dialog
      .getByLabel("Current Owner password", { exact: true })
      .fill(password);
    const response = page.waitForResponse((response) => {
      return (
        response.url().includes("/_serverFn/") &&
        response.request().method() === "POST"
      );
    });
    await dialog
      .getByRole("button", { name: "Confirm reset", exact: true })
      .click();
    const result = await response;
    expect(result.headers()["cache-control"]).toContain("no-store");
    const startRequest = result.request();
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
    expect(csrf.status).toBe(403);
    const credential = await issue(installation.url, h.cookie);
    const bearer = await fetch(startRequest.url(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: installation.url,
        "X-Patchbay-Request": "1",
        Authorization: `Bearer ${credential.token}`,
      },
      body: startRequest.postData() ?? "",
    });
    const bearerBody = await bearer.text();
    expect(bearerBody).toContain("FORBIDDEN");
    expect(replayBody + bearerBody).not.toContain(h.group.password);
    const revealed = dialog.getByLabel("Enrollment Password", { exact: true });
    await expect(revealed).toHaveAttribute("type", "password");
    await dialog
      .getByRole("button", { name: "Show password", exact: true })
      .click();
    await expect(revealed).toHaveAttribute("type", "text");
    const current = await revealed.inputValue();
    expect(current).not.toBe(h.group.password);
    const denied = await h.call();
    expect(denied.status).toBe(401);
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page
      .getByRole("button", { name: "Reset access", exact: true })
      .click();
    await expect(
      dialog.getByLabel("Current Owner password", { exact: true }),
    ).toHaveValue("");
    await expect(
      dialog.getByLabel("Enrollment Password", { exact: true }),
    ).toHaveCount(0);
    await page.goto(`${installation.url}/connections`);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const reenrolled = await h.client.enroll(page, h.group.resource, current);
    const allowed = await h.call(reenrolled.access_token);
    expect(allowed.body.result).toBeDefined();
  } finally {
    await h.close();
  }
});

test("reset invalidates pending proof, consent, code and rotated credentials durably while preserving another group's remembered proof", async ({
  installation,
  page,
  browser,
}) => {
  const h = await resetHarness(installation, page);
  const isolated = await browser.newContext();
  try {
    const beforeProof = await isolated.newPage();
    await beforeProof.goto(h.client.authorization(h.group.resource).url);
    await expect(
      beforeProof.getByLabel("Enrollment Password", { exact: true }),
    ).toBeVisible();
    const consent = await page.context().newPage();
    await consent.goto(h.client.authorization(h.group.resource).url);
    await expect(
      consent.getByRole("button", { name: "Authorize client", exact: true }),
    ).toBeVisible();
    const pending = await h.client.authorize(page, h.group.resource);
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
    const other = await h.client.enroll(
      page,
      h.other.resource,
      h.other.password,
    );
    const reset = await h.reset();
    expect(reset.status).toBe(200);
    await beforeProof
      .getByLabel("Enrollment Password", { exact: true })
      .fill(reset.body.enrollmentPassword);
    await beforeProof
      .getByRole("button", { name: "Continue", exact: true })
      .click();
    await expect(beforeProof.getByRole("alert")).toBeVisible();
    await consent
      .getByRole("button", { name: "Authorize client", exact: true })
      .click();
    await expect(consent.getByRole("alert")).toBeVisible();
    const pendingExchange = await h.client.exchange(
      pending.code,
      pending.verifier,
      h.group.resource,
    );
    expect(pendingExchange.status).toBe(400);
    await h.server.stop();
    const restarted = h.serve();
    await restarted.ready();
    const traffic = h.upstream.calls.length;
    for (const tokens of [h.tokens, first, latest, sibling]) {
      const denied = await h.call(tokens.access_token);
      expect(denied.status).toBe(401);
      const refresh = await h.client.refresh(
        tokens.refresh_token,
        h.group.resource,
      );
      expect(refresh.status).toBe(400);
    }
    const code = await h.client.exchange(
      pending.code,
      pending.verifier,
      h.group.resource,
    );
    expect(code.status).toBe(400);
    expect(h.upstream.calls).toHaveLength(traffic);
    await page.goto(h.client.authorization(h.group.resource).url);
    await expect(
      page.getByLabel("Enrollment Password", { exact: true }),
    ).toBeVisible();
    await page
      .getByLabel("Enrollment Password", { exact: true })
      .fill(h.group.password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("invalid");
    await expect(
      page.getByLabel("Enrollment Password", { exact: true }),
    ).toHaveValue(h.group.password);
    for (const invalid of [
      ` ${reset.body.enrollmentPassword}`,
      reset.body.enrollmentPassword.toUpperCase(),
    ]) {
      await page
        .getByLabel("Enrollment Password", { exact: true })
        .fill(invalid);
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(page.getByRole("alert")).toContainText("invalid");
    }
    const otherRemembered = await h.client.enroll(page, h.other.resource);
    const refresh = await h.client.refresh(
      other.refresh_token,
      h.other.resource,
    );
    expect(refresh.status).toBe(200);
    const otherFresh = await refresh.json();
    const otherCall = await h.call(otherFresh.access_token, h.other.resource);
    expect(otherCall.body.result).toBeDefined();
    const rememberedCall = await h.call(
      otherRemembered.access_token,
      h.other.resource,
    );
    expect(rememberedCall.body.result).toBeDefined();
    const current = await h.request(
      `access-groups/${h.group.id}/enrollment/reveal`,
      "POST",
      { currentPassword: password },
    );
    expect(current.body.enrollmentPassword).toBe(reset.body.enrollmentPassword);
    const enrolled = await h.client.enroll(
      page,
      h.group.resource,
      current.body.enrollmentPassword,
    );
    const allowed = await h.call(enrolled.access_token);
    expect(allowed.body.result).toBeDefined();
    const listed = await h.authorizations(h.group.id);
    expect(listed.filter((item) => item.status === "active")).toHaveLength(1);
    expect(h.upstream.sideEffects()).toBe(3);
    await restarted.stop();
    const logs = await restarted.result();
    for (const secret of [
      h.group.password,
      reset.body.enrollmentPassword,
      latest.access_token,
      latest.refresh_token,
      "T10-Connection-canary",
      "T10-private-argument",
      "Selected account result",
    ]) {
      expect(logs.stdout + logs.stderr).not.toContain(secret);
    }
  } finally {
    await isolated.close();
    await h.close();
  }
});

test("reset rejects unauthorized, CSRF, malformed, stale and wrong-password requests without changing current authority", async ({
  installation,
  page,
}) => {
  const h = await resetHarness(installation, page);
  try {
    const path = `${installation.url}/api/management/v1/access-groups/${h.group.id}/access/reset`;
    const input = {
      currentPassword: password,
      revision: h.group.revision,
      generation: h.group.generation,
    };
    for (const credential of [
      undefined,
      h.tokens.access_token,
      h.group.password,
    ]) {
      const response = await fetch(path, {
        method: "POST",
        headers: {
          Origin: installation.url,
          "Content-Type": "application/json",
          "X-Patchbay-Request": "1",
          ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
        },
        body: JSON.stringify(input),
      });
      expect(response.status).toBe(401);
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
      const response = await fetch(path, {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      });
      expect(response.status).toBe(403);
    }
    for (const [body, id, status] of [
      [{ ...input, currentPassword: "wrong-password-canary" }, h.group.id, 401],
      [{ ...input, revision: h.group.revision + 1 }, h.group.id, 409],
      [{ ...input, generation: h.group.generation + 1 }, h.group.id, 409],
      [{ ...input, extra: true }, h.group.id, 400],
      [{ ...input, id: h.other.id }, h.group.id, 400],
      [{ ...input, generation: 0 }, h.group.id, 400],
      [input, "malformed", 400],
      [input, "00000000-0000-4000-8000-000000000000", 409],
    ] as const) {
      const rejected = await h.reset(body, id);
      expect(rejected.status).toBe(status);
      expect(JSON.stringify(rejected.body)).not.toContain(password);
      expect(JSON.stringify(rejected.body)).not.toContain(h.group.password);
    }
    const unchanged = await h.request(`access-groups/${h.group.id}`);
    expect(unchanged.body.generation).toBe(h.group.generation);
    expect(unchanged.body.revision).toBe(h.group.revision);
    const reveal = await h.request(
      `access-groups/${h.group.id}/enrollment/reveal`,
      "POST",
      { currentPassword: password },
    );
    expect(reveal.body.enrollmentPassword).toBe(h.group.password);
    const allowed = await h.call();
    expect(allowed.body.result).toBeDefined();
    const reset = await h.reset();
    expect(reset.status).toBe(200);
    const replay = await h.reset();
    expect(replay.status).toBe(409);
    await installation.advanceClock(300_001);
    const recovered = await h.request(
      `access-groups/${h.group.id}/enrollment/reveal`,
      "POST",
      { currentPassword: password },
    );
    expect(recovered.body.enrollmentPassword).toBe(
      reset.body.enrollmentPassword,
    );
    const safe = await h.request("access-groups");
    for (const secret of [
      h.group.password,
      reset.body.enrollmentPassword,
      h.tokens.access_token,
      h.tokens.refresh_token,
      password,
    ]) {
      expect(JSON.stringify(safe.body)).not.toContain(secret);
    }
  } finally {
    await h.close();
  }
});

test("reset during final invocation DNS denies the native request after SDK preparation", async ({
  installation,
  page,
}) => {
  const h = await resetHarness(installation, page);
  const loader = join(installation.directory, "controlled-revocation-dns.mjs");
  const counter = join(installation.directory, "dns-count");
  const hold = join(installation.directory, "dns-hold");
  try {
    const sibling = await h.client.enroll(
      page,
      h.other.resource,
      h.other.password,
    );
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
      credential: { type: "bearer", secret: "T10-Connection-canary" },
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
    const pending = h.call(
      h.tokens.access_token,
      h.group.resource,
      fingerprint,
    );
    await expect
      .poll(async () => {
        const value = await readFile(counter, "utf8");
        return Number(value);
      })
      .toBe(4);
    const revoked = await h.reset();
    expect(revoked.status).toBe(200);
    expect(h.upstream.sideEffects()).toBe(0);
    await rm(hold);
    const denied = await pending;
    expect(denied.body.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(denied.body.error?.data.mayHaveExecuted).not.toBe(true);
    expect(h.upstream.sideEffects()).toBe(0);
    const allowed = await h.call(
      sibling.access_token,
      h.other.resource,
      fingerprint,
    );
    expect(allowed.body.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await rm(hold, { force: true });
    h.upstream.release();
    await h.close();
  }
});

for (const phase of ["discovery", "SDK preparation"] as const) {
  test(`reset during held ${phase} denies later handoff while a sibling still invokes`, async ({
    installation,
    page,
  }) => {
    const h = await resetHarness(installation, page);
    try {
      const sibling = await h.client.enroll(
        page,
        h.other.resource,
        h.other.password,
      );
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
      const revoked = await h.reset();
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
      const allowed = await h.call(sibling.access_token, h.other.resource);
      expect(allowed.body.result).toBeDefined();
      expect(h.upstream.sideEffects()).toBe(1);
    } finally {
      h.upstream.release();
      await h.close();
    }
  });
}

test("dispatch-first result may finish once after reset but later work never invokes", async ({
  installation,
  page,
}) => {
  const h = await resetHarness(installation, page);
  try {
    const sibling = await h.client.enroll(
      page,
      h.other.resource,
      h.other.password,
    );
    h.upstream.controls.callMode = "hold";
    const pending = h.call();
    await expect.poll(() => h.upstream.sideEffects()).toBe(1);
    const revoked = await h.reset();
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
    const allowed = await h.call(sibling.access_token, h.other.resource);
    expect(allowed.body.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(2);
  } finally {
    h.upstream.release();
    await h.close();
  }
});

for (const operation of ["code exchange", "refresh"] as const) {
  test(`reset prevents a ${operation} begun earlier from issuing when its held body completes`, async ({
    installation,
    page,
  }) => {
    const h = await resetHarness(installation, page);
    let outgoing: ReturnType<typeof httpRequest> | undefined;
    try {
      const other = await h.client.enroll(
        page,
        h.other.resource,
        h.other.password,
      );
      let input = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: h.client.id,
        refresh_token: h.tokens.refresh_token,
        resource: h.group.resource,
      });
      if (operation === "code exchange") {
        const code = await h.client.authorize(page, h.group.resource);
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
      const reset = await h.reset();
      expect(reset.status).toBe(200);
      outgoing?.end(encoded.slice(-1));
      const response = await pending;
      expect(response.status).toBe(400);
      const error = await response.json();
      expect(error.error).toBe("invalid_grant");
      const denied = await h.call();
      expect(denied.status).toBe(401);
      expect(h.upstream.sideEffects()).toBe(0);
      const allowed = await h.call(other.access_token, h.other.resource);
      expect(allowed.body.result).toBeDefined();
      expect(h.upstream.sideEffects()).toBe(1);
    } finally {
      outgoing?.destroy();
      await h.close();
    }
  });
}

for (const operation of ["code exchange", "refresh"] as const) {
  test(`concurrent ${operation} and reset cannot restore any old group authority`, async ({
    installation,
    page,
  }) => {
    const h = await resetHarness(installation, page);
    try {
      const other = await h.client.enroll(
        page,
        h.other.resource,
        h.other.password,
      );
      let currentPassword = h.group.password;
      for (let iteration = 0; iteration < 3; iteration++) {
        const state = await h.request(`access-groups/${h.group.id}`);
        const approved =
          operation === "code exchange"
            ? await h.client.authorize(
                page,
                h.group.resource,
                iteration === 0 ? undefined : currentPassword,
              )
            : await h.client.enroll(
                page,
                h.group.resource,
                iteration === 0 ? undefined : currentPassword,
              );
        const issuance =
          "code" in approved
            ? h.client.exchange(
                approved.code,
                approved.verifier,
                h.group.resource,
              )
            : h.client.refresh(approved.refresh_token, h.group.resource);
        const [issued, reset] = await Promise.all([
          issuance,
          h.reset({
            currentPassword: password,
            revision: state.body.revision,
            generation: state.body.generation,
          }),
        ]);
        expect(reset.status).toBe(200);
        currentPassword = reset.body.enrollmentPassword;
        expect([200, 400]).toContain(issued.status);
        if (issued.status === 200) {
          const descendant = await issued.json();
          const denied = await h.call(descendant.access_token);
          expect(denied.status).toBe(401);
          const refresh = await h.client.refresh(
            descendant.refresh_token,
            h.group.resource,
          );
          expect(refresh.status).toBe(400);
        }
        if ("access_token" in approved) {
          const denied = await h.call(approved.access_token);
          expect(denied.status).toBe(401);
        }
      }
      expect(h.upstream.sideEffects()).toBe(0);
      const continued = await h.client.refresh(
        other.refresh_token,
        h.other.resource,
      );
      expect(continued.status).toBe(200);
      const fresh = await continued.json();
      const allowed = await h.call(fresh.access_token, h.other.resource);
      expect(allowed.body.result).toBeDefined();
      expect(h.upstream.sideEffects()).toBe(1);
    } finally {
      await h.close();
    }
  });
}

for (const failure of [
  "response loss",
  "output write failure",
  "malformed receipt",
  "output close failure",
  "receipt pipe closure",
] as const) {
  test(`CLI ${failure} after a committed reset reports uncertainty and recovers by reveal without a second reset`, async ({
    installation,
    page,
  }) => {
    const h = await resetHarness(installation, page);
    let resets = 0;
    const proxy = createServer(async (incoming, outgoing) => {
      const [error] = await tryCatch(async () => {
        const chunks: Buffer[] = [];
        for await (const chunk of incoming) {
          chunks.push(Buffer.from(chunk));
        }
        const response = await fetch(`${installation.url}${incoming.url}`, {
          method: incoming.method ?? "GET",
          headers: {
            ...(incoming.headers.authorization
              ? { Authorization: incoming.headers.authorization }
              : {}),
            ...(incoming.headers["content-type"]
              ? { "Content-Type": incoming.headers["content-type"] }
              : {}),
          },
          ...((incoming.method ?? "GET") === "GET"
            ? {}
            : { body: Buffer.concat(chunks).toString("utf8") }),
        });
        let body = await response.text();
        if (incoming.url?.endsWith("/access/reset")) {
          resets++;
          expect(response.status).toBe(200);
          if (failure === "response loss") {
            outgoing.destroy();
            return;
          }
          if (failure === "malformed receipt") {
            body = JSON.stringify({
              ...JSON.parse(body),
              generation: "invalid",
            });
          }
        }
        outgoing
          .writeHead(response.status, {
            "Content-Type":
              response.headers.get("content-type") ?? "application/json",
          })
          .end(body);
      });
      if (error) {
        outgoing.destroy();
      }
    });
    try {
      proxy.listen(0, "127.0.0.1");
      await once(proxy, "listening");
      const address = proxy.address();
      if (!address || typeof address === "string") {
        throw new Error("Proxy did not bind");
      }
      const credential = await issue(installation.url, h.cookie);
      const output = join(installation.directory, "uncertain-password");
      const environment: Record<string, string> = {
        PATCHBAY_MANAGEMENT_TOKEN: credential.token,
      };
      if (
        failure === "output write failure" ||
        failure === "output close failure"
      ) {
        const loader = join(
          installation.directory,
          "operator-output-fault.mjs",
        );
        await writeFile(
          loader,
          `import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
const original = fs.open;
fs.open = async (...args) => {
  const file = await original(...args);
  if (args[0] === ${JSON.stringify(output)}) {
    ${failure === "output close failure" ? `const close = file.close.bind(file); file.close = async () => { await close(); throw new Error("Controlled output close failure"); };` : `file.writeFile = async () => { throw Object.assign(new Error("Controlled output storage failure"), { code: "ENOSPC" }); };`}
  }
  return file;
};
syncBuiltinESMExports();`,
        );
        environment.NODE_OPTIONS = `--import ${loader}`;
      }
      const command = installation.launch(
        [
          "access-group",
          "reset-access",
          "--url",
          `http://127.0.0.1:${address.port}`,
          "--id",
          h.group.id,
          "--input-stdin",
          "--output",
          output,
          "--json",
        ],
        false,
        JSON.stringify({
          currentPassword: password,
          revision: h.group.revision,
          generation: h.group.generation,
        }),
        environment,
      );
      if (failure === "receipt pipe closure") {
        command.child.stdout?.destroy();
      }
      const result = await command.result();
      expect(result.code).toBe(1);
      expect(JSON.parse(result.stderr).error.code).toBe(
        failure === "response loss" || failure === "malformed receipt"
          ? "RESET_UNCONFIRMED"
          : "RESET_OUTPUT_UNCONFIRMED",
      );
      expect(result.stderr).toContain("Do not reset again");
      expect(result.stderr).toContain("reveal");
      expect(resets).toBe(1);
      const state = await h.request(`access-groups/${h.group.id}`);
      expect(state.body.generation).toBe(h.group.generation + 1);
      const denied = await h.call();
      expect(denied.status).toBe(401);
      const recovered = await h.request(
        `access-groups/${h.group.id}/enrollment/reveal`,
        "POST",
        { currentPassword: password },
      );
      expect(recovered.status).toBe(200);
      const secret = recovered.body.enrollmentPassword;
      expect(secret).not.toBe(h.group.password);
      const tokens = await h.client.enroll(page, h.group.resource, secret);
      const allowed = await h.call(tokens.access_token);
      expect(allowed.body.result).toBeDefined();
      expect(resets).toBe(1);
      for (const value of [
        secret,
        h.group.password,
        password,
        credential.token,
      ]) {
        expect(result.stdout + result.stderr).not.toContain(value);
      }
    } finally {
      proxy.closeAllConnections();
      proxy.close();
      await once(proxy, "close");
      await h.close();
    }
  });
}

test("reset rejects an already created protocol interaction before its first enrollment-page visit", async ({
  installation,
  page,
  browser,
}) => {
  const h = await resetHarness(installation, page);
  const isolated = await browser.newContext();
  try {
    const start = await isolated.request.get(
      h.client.authorization(h.group.resource).url,
      { maxRedirects: 0 },
    );
    expect(start.status()).toBe(303);
    const location = start.headers().location;
    expect(location).toContain("/oauth/interaction/");
    const reset = await h.reset();
    expect(reset.status).toBe(200);
    const landing = await isolated.request.get(
      new URL(location ?? "", installation.url).href,
    );
    expect(landing.status()).toBe(400);
    const freshPage = await isolated.newPage();
    const tokens = await h.client.enroll(
      freshPage,
      h.group.resource,
      reset.body.enrollmentPassword,
    );
    const allowed = await h.call(tokens.access_token);
    expect(allowed.body.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(1);
  } finally {
    await isolated.close();
    await h.close();
  }
});

test("reset preserves Selected approvals, explicit blocks, classification, Connection credentials and sibling policies", async ({
  installation,
  page,
}) => {
  const h = await resetHarness(installation, page);
  try {
    const changed = await h.request(
      `access-groups/${h.group.id}/grants/${h.work.id}`,
      "PUT",
      { revision: h.group.revision, mode: "selected" },
    );
    expect(changed.status).toBe(200);
    const path = `access-groups/${h.group.id}/grants/${h.work.id}/tools`;
    const initial = await h.request(path);
    const tool = initial.body.tools[0];
    const selected = await h.request(`${path}/${tool.id}`, "PUT", {
      revision: initial.body.revision,
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
      selected: true,
      blocked: true,
    });
    expect(selected.status).toBe(200);
    const classified = await h.request(
      `connections/${h.work.id}/tools/${tool.id}/classification`,
      "PUT",
      {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        classificationRevision: tool.classificationRevision,
        classification: "read-only",
      },
    );
    expect(classified.status).toBe(200);
    const policy = await h.request(path);
    const siblingPolicy = await h.request(
      `access-groups/${h.other.id}/grants/${h.work.id}/tools`,
    );
    const connection = await h.request(`connections/${h.work.id}`);
    const reset = await h.reset({
      currentPassword: password,
      revision: policy.body.revision,
      generation: h.group.generation,
    });
    expect(reset.status).toBe(200);
    const after = await h.request(path);
    expect(after.body).toEqual({
      ...policy.body,
      revision: policy.body.revision + 1,
    });
    const siblingAfter = await h.request(
      `access-groups/${h.other.id}/grants/${h.work.id}/tools`,
    );
    expect(siblingAfter.body).toEqual(siblingPolicy.body);
    const connectionAfter = await h.request(`connections/${h.work.id}`);
    expect(connectionAfter.body).toEqual(connection.body);
    const fresh = await h.client.enroll(
      page,
      h.group.resource,
      reset.body.enrollmentPassword,
    );
    const blocked = await h.call(fresh.access_token);
    expect(blocked.body.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.sideEffects()).toBe(0);
    const current = await h.request(path);
    const unblocked = await h.request(`${path}/${tool.id}`, "PUT", {
      revision: current.body.revision,
      definitionFingerprint: tool.fingerprint,
      observationRevision: tool.observationRevision,
      blocked: false,
    });
    expect(unblocked.status).toBe(200);
    const allowed = await h.call(fresh.access_token);
    expect(allowed.body.result).toBeDefined();
    expect(h.upstream.sideEffects()).toBe(1);
    expect(
      h.upstream.calls.filter((call) => call.method === "tools/call"),
    ).toMatchObject([{ authorization: "Bearer T10-Connection-canary" }]);
  } finally {
    await h.close();
  }
});

test("dashboard lost reset response retains input and uses password-checked reveal without an automatic second reset", async ({
  installation,
  page,
}) => {
  const h = await resetHarness(installation, page);
  let resets = 0;
  try {
    await page.goto(`${installation.url}/login`);
    await page.getByLabel("Email", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("link", { name: "Access Groups", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Inspect Reset users", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Reset access", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Reset access",
      exact: true,
    });
    await dialog
      .getByLabel("Current Owner password", { exact: true })
      .fill(password);
    await page.route("**/_serverFn/**", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      resets++;
      const result = await route.fetch();
      expect(result.status()).toBe(200);
      await route.abort("failed");
    });
    await dialog
      .getByRole("button", { name: "Confirm reset", exact: true })
      .click();
    await expect(dialog.getByRole("alert")).toContainText("unconfirmed");
    await expect(
      dialog.getByLabel("Current Owner password", { exact: true }),
    ).toHaveValue(password);
    const state = await h.request(`access-groups/${h.group.id}`);
    expect(state.body.generation).toBe(h.group.generation + 1);
    const denied = await h.call();
    expect(denied.status).toBe(401);
    expect(resets).toBe(1);
    await page.unroute("**/_serverFn/**");
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await page
      .getByRole("button", { name: "Reveal Enrollment Password", exact: true })
      .click();
    const reveal = page.getByRole("dialog", {
      name: "Enrollment Password",
      exact: true,
    });
    await reveal
      .getByLabel("Current Owner password", { exact: true })
      .fill(password);
    await reveal
      .getByRole("button", { name: "Reveal password", exact: true })
      .click();
    const secret = reveal.getByLabel("Enrollment Password", { exact: true });
    await expect(secret).toHaveAttribute("type", "password");
    const current = await secret.inputValue();
    expect(current).not.toBe(h.group.password);
    expect(resets).toBe(1);
    const revoked = await h.request("owner/logout-all", "POST");
    expect(revoked.status).toBe(200);
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const tokens = await h.client.enroll(page, h.group.resource, current);
    const allowed = await h.call(tokens.access_token);
    expect(allowed.body.result).toBeDefined();
  } finally {
    if (!page.isClosed()) {
      await page.unroute("**/_serverFn/**");
    }
    await h.close();
  }
});

test("storage failure during a reset request preserves old enrollment and runtime authority after restart", async ({
  installation,
  page,
}) => {
  const h = await resetHarness(installation, page);
  try {
    await h.server.stop();
    const flags = ["--origin", installation.url, "--dev-consumer-oauth"];
    const fileLimit = await installation.startupWriteLimit(flags);
    const faulted = installation.serve(flags, fileLimit);
    await faulted.ready();
    const [error, response] = await tryCatch(() => h.reset());
    expect(error !== null || response?.status !== 200).toBe(true);
    await faulted.stop();
    const restarted = h.serve();
    await restarted.ready();
    const state = await h.request(`access-groups/${h.group.id}`);
    expect(state.body.generation).toBe(h.group.generation);
    expect(state.body.revision).toBe(h.group.revision);
    const revealed = await h.request(
      `access-groups/${h.group.id}/enrollment/reveal`,
      "POST",
      { currentPassword: password },
    );
    expect(revealed.body.enrollmentPassword).toBe(h.group.password);
    const allowed = await h.call();
    expect(allowed.body.result).toBeDefined();
    const rotated = await h.client.refresh(
      h.tokens.refresh_token,
      h.group.resource,
    );
    expect(rotated.status).toBe(200);
  } finally {
    await h.close();
  }
});
