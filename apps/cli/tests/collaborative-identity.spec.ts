import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { githubAuthorizationSchema } from "@patchbay/contracts";
import type { APIRequestContext, Page } from "@playwright/test";
import { friend, githubFixture, operator } from "./github-fixture.js";
import { httpRequest } from "./http.js";
import { createInstallation, expect, test } from "./installation.js";

type Installation = Awaited<ReturnType<typeof createInstallation>>;

function serveArguments(installation: Installation) {
  return [
    "serve",
    "--data-dir",
    installation.dataDir,
    "--port",
    String(installation.port),
    "--origin",
    installation.url,
  ];
}

async function issueSetup(installation: Installation, name = "setup-code") {
  const output = join(installation.directory, name);
  const result = await installation
    .launch([
      "operator",
      "setup",
      "--data-dir",
      installation.dataDir,
      "--output",
      output,
      "--json",
    ])
    .result();
  expect(result.code, result.stderr).toBe(0);
  const delivered = await readFile(output, "utf8");
  const code = delivered.trim();
  const file = await stat(output);
  expect(file.mode & 0o777).toBe(0o600);
  expect(result.stdout + result.stderr).not.toContain(code);
  return code;
}

async function reachConfirmation(page: Page, url: string, code: string) {
  await page.goto(`${url}/setup`);
  await page.getByLabel("Setup code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await expect(
    page.getByRole("heading", { name: "Confirm Installation Operator" }),
  ).toBeVisible();
}

async function githubSignIn(page: Page, url: string) {
  await page.goto(`${url}/login`);
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
}

function browserHeaders(origin: string) {
  return {
    Origin: origin,
    "Content-Type": "application/json",
    "X-Patchbay-Request": "1",
  };
}

function submitConfirmation(
  client: APIRequestContext,
  origin: string,
  githubAccountId: number,
) {
  return client.post(`${origin}/api/identity/confirm-operator`, {
    headers: browserHeaders(origin),
    data: { githubAccountId: String(githubAccountId) },
  });
}

test("a non-JSON setup response shows safe feedback and retains the form input", async ({
  installation,
  page,
}) => {
  const code = await issueSetup(installation);
  const github = await githubFixture(installation.url);
  try {
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    );
    await server.ready();
    await page.route("**/api/identity/setup", (route) => {
      return route.fulfill({
        status: 413,
        contentType: "text/plain",
        body: "Proxy response details",
      });
    });
    await page.goto(`${installation.url}/setup`);
    const input = page.getByLabel("Setup code", { exact: true });
    await input.fill(code);
    await page.getByRole("button", { name: "Continue with GitHub" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "The request is too large",
    );
    await expect(page.getByRole("alert")).not.toContainText("Proxy response");
    await expect(input).toHaveValue(code);
  } finally {
    await github.close();
  }
});

test("failed private setup delivery preserves the previous code and its browser continuation", async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation);
  const github = await githubFixture(installation.url);
  try {
    await github.intercept(context);
    const args = serveArguments(installation);
    const server = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await server.ready();
    await reachConfirmation(page, installation.url, code);
    await server.stop();

    const preload = join(installation.directory, "setup-delivery-fault.mjs");
    const marker = join(installation.directory, "observed-delivery-fault");
    const output = join(installation.directory, "failed-output");
    await writeFile(
      preload,
      `import fs from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const phase = process.env.PATCHBAY_TEST_SETUP_DELIVERY_FAILURE;
function fault() {
  writeFileSync(${JSON.stringify(marker)}, phase);
  return Object.assign(new Error("private delivery fault canary"), { code: "EIO" });
}
const open = fs.open;
fs.open = async (...args) => {
  const file = await open(...args);
  if (args[0] === ${JSON.stringify(output)} + "-" + phase && phase !== "terminal") {
    file[phase] = async () => { throw fault(); };
  }
  return file;
};
syncBuiltinESMExports();
if (phase === "terminal") {
  const stdout = process.stdout;
  Object.defineProperty(stdout, "isTTY", { value: true });
  const write = stdout.write;
  stdout.write = function(chunk, ...args) {
    if (!String(chunk).startsWith("Private setup code")) {
      return write.call(this, chunk, ...args);
    }
    const error = fault();
    const callback = args.find((argument) => typeof argument === "function");
    if (!callback) throw error;
    process.nextTick(callback, error);
    return false;
  };
}`,
    );
    for (const phase of ["writeFile", "sync", "terminal"]) {
      const failed = await installation
        .launch(
          [
            "operator",
            "setup",
            "--data-dir",
            installation.dataDir,
            ...(phase === "terminal"
              ? []
              : ["--output", `${output}-${phase}`, "--json"]),
          ],
          false,
          undefined,
          {
            NODE_OPTIONS: `--import ${preload}`,
            PATCHBAY_TEST_SETUP_DELIVERY_FAILURE: phase,
          },
        )
        .result();
      expect(failed.code).toBe(1);
      expect(JSON.parse(failed.stderr).error.code).toBe("SETUP_OUTPUT_FAILED");
      const observed = await readFile(marker, "utf8");
      expect(observed).toBe(phase);
      expect(failed.stdout + failed.stderr).not.toContain(
        "private delivery fault canary",
      );
    }

    const restarted = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await restarted.ready();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Confirm Installation Operator" }),
    ).toBeVisible();

    const admitted = await fetch(`${installation.url}/api/identity/setup`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ code }),
    });
    expect(admitted.status).toBe(200);
    await admitted.body?.cancel();
    const confirmed = await submitConfirmation(
      page.request,
      installation.url,
      operator.id,
    );
    expect(confirmed.status()).toBe(200);
  } finally {
    await github.close();
  }
});

test("GitHub email endpoint failures preserve known sign-in and deny first-time signup", async ({
  installation,
  page,
  context,
}) => {
  test.setTimeout(45_000);
  const code = await issueSetup(installation);
  const github = await githubFixture(installation.url);
  try {
    await github.intercept(context);
    const { url } = installation;
    const args = serveArguments(installation);
    const server = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await server.ready();
    await reachConfirmation(page, url, code);
    await page
      .getByRole("button", { name: "Confirm Installation Operator" })
      .click();
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/);
    const workspace = page.url();
    const failures = ["network", "json"] as const;
    for (const emailFailure of failures) {
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(`${url}/login`);
      github.select({ ...operator, login: "octocat-renamed", emailFailure });
      await githubSignIn(page, url);
      await expect(page).toHaveURL(workspace);
      await expect(
        page.getByText("@octocat-renamed", { exact: true }),
      ).toBeVisible();
    }

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(`${url}/login`);
    await server.stop();
    const setting = await installation
      .launch([
        "operator",
        "signup",
        "--data-dir",
        installation.dataDir,
        "--public-signup",
        "on",
      ])
      .result();
    expect(setting.code, setting.stderr).toBe(0);
    const restarted = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await restarted.ready();
    for (const emailFailure of failures) {
      github.select({ ...friend, emailFailure });
      await githubSignIn(page, url);
      await expect(page.getByRole("alert")).toContainText(
        "GitHub sign-in could not be completed",
      );
      await page.goto(`${url}/workspaces`);
      await expect(page).toHaveURL(`${url}/login`);
    }

    github.select(friend);
    await githubSignIn(page, url);
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/);
    expect(page.url()).not.toBe(workspace);
  } finally {
    await github.close();
  }
});

test("legacy Start setup leaves the collaborative proof-attempt budget available", async ({
  installation,
  page,
  context,
}) => {
  const owner = await createInstallation();
  const github = await githubFixture(installation.url);
  try {
    await owner.bootstrapOwner("owner-proof");
    const ownerServer = owner.serve(["--origin", owner.url]);
    await ownerServer.ready();
    await page.goto(`${owner.url}/setup`);
    await page.getByLabel("Setup code", { exact: true }).fill("wrong-code");
    await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
    await page
      .getByLabel("Password", { exact: true })
      .fill("Owner fixture password.");
    const sent = page.waitForRequest((request) => {
      return (
        request.url().includes("/_serverFn/") && request.method() === "POST"
      );
    });
    await page.getByRole("button", { name: "Create Owner" }).click();
    const original = await sent;
    const originalBody = original.postData();
    if (!originalBody) {
      throw new Error("Expected the legacy Start setup request body.");
    }
    await expect(page.getByRole("alert")).toContainText("invalid or expired");
    await ownerServer.stop();

    const code = await issueSetup(installation);
    const args = serveArguments(installation);
    const server = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await server.ready();
    const headers = await original.allHeaders();
    const { url } = installation;
    const destination = new URL(original.url());
    destination.host = new URL(url).host;
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await httpRequest(destination.href, {
        method: "POST",
        headers: { ...headers, host: destination.host, origin: url },
        body: originalBody,
      });
      expect(response.status).toBe(403);
      const failure = await response.text();
      expect(failure).toContain("FORBIDDEN");
    }

    await github.intercept(context);
    await reachConfirmation(page, url, code);
    const confirmed = await submitConfirmation(page.request, url, operator.id);
    expect(confirmed.status()).toBe(200);
  } finally {
    await owner.dispose();
    await github.close();
  }
});

test("private CLI proof links GitHub and returns to the same Personal Workspace after restart", async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation);
  const github = await githubFixture(installation.url);
  try {
    await github.intercept(context);
    const args = serveArguments(installation);
    const server = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await server.ready();

    await page.goto(`${installation.url}/setup`);
    await page.getByLabel("Setup code", { exact: true }).fill("wrong-code");
    await page.getByRole("button", { name: "Continue with GitHub" }).click();
    await expect(page.getByRole("alert")).toContainText("invalid or expired");
    await page.getByLabel("Setup code", { exact: true }).fill(code);
    await page.getByRole("button", { name: "Continue with GitHub" }).click();
    await expect(
      page.getByRole("heading", { name: "Confirm Installation Operator" }),
    ).toBeVisible();
    await expect(page.getByText(operator.email, { exact: true })).toBeVisible();
    expect((await installation.status()).setup).toBe("required");
    await page
      .getByRole("button", { name: "Confirm Installation Operator" })
      .click();
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/);
    const workspace = page.url();
    await expect(
      page.getByRole("heading", { name: "Personal Workspace" }),
    ).toBeVisible();
    await expect(
      page.getByText("Installation Operator", { exact: true }),
    ).toBeVisible();
    expect((await installation.status()).setup).toBe("complete");
    expect(server.output().stdout + server.output().stderr).not.toContain(code);

    await server.stop();
    const restarted = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await restarted.ready();
    await page.reload();
    await expect(page).toHaveURL(workspace);
    await expect(
      page.getByRole("heading", { name: "Personal Workspace" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(`${installation.url}/login`);
    await page.getByRole("button", { name: "Sign in with GitHub" }).click();
    await expect(page).toHaveURL(workspace);
    await expect(
      page.getByRole("heading", { name: "Personal Workspace" }),
    ).toBeVisible();
  } finally {
    await github.close();
  }
});

test("public signup is private by default and grants each new GitHub User only a Personal Workspace", async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation);
  const github = await githubFixture(installation.url);
  try {
    await github.intercept(context);
    const args = serveArguments(installation);
    const server = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await server.ready();

    await reachConfirmation(page, installation.url, code);
    await page
      .getByRole("button", { name: "Confirm Installation Operator" })
      .click();
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/);
    const operatorWorkspace = page.url();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(`${installation.url}/login`);

    github.select(friend);
    await githubSignIn(page, installation.url);
    await expect(page.getByRole("alert")).toContainText(
      "Public signup is closed",
    );
    await page.goto(operatorWorkspace);
    await expect(page).toHaveURL(`${installation.url}/login`);

    await server.stop();
    const settings = [
      "operator",
      "signup",
      "--data-dir",
      installation.dataDir,
      "--public-signup",
    ];
    const enabled = await installation
      .launch([...settings, "on", "--json"])
      .result();
    expect(enabled.code, enabled.stderr).toBe(0);
    expect(JSON.parse(enabled.stdout)).toEqual({ publicSignup: true });

    const publicServer = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await publicServer.ready();
    github.select({ ...friend, verified: false });
    await githubSignIn(page, installation.url);
    await expect(page.getByRole("alert")).toContainText(
      "GitHub sign-in could not be completed",
    );

    github.select({ ...friend, email: operator.email.toUpperCase() });
    await githubSignIn(page, installation.url);
    await expect(page.getByRole("alert")).toContainText(
      "GitHub sign-in could not be completed",
    );
    await page.goto(operatorWorkspace);
    await expect(page).toHaveURL(`${installation.url}/login`);

    github.select(friend);
    await githubSignIn(page, installation.url);
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/);
    const friendWorkspace = page.url();
    expect(friendWorkspace).not.toBe(operatorWorkspace);
    await expect(page.getByText(friend.email, { exact: true })).toBeVisible();
    await expect(
      page.getByText("Installation Operator", { exact: true }),
    ).toHaveCount(0);
    expect((await page.request.get(operatorWorkspace)).status()).toBe(404);
    expect(
      (
        await page.request.get(`${installation.url}/api/management/v1/owner`)
      ).status(),
    ).toBe(404);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(`${installation.url}/login`);

    await publicServer.stop();
    const disabled = await installation
      .launch([...settings, "off", "--json"])
      .result();
    expect(disabled.code, disabled.stderr).toBe(0);
    expect(JSON.parse(disabled.stdout)).toEqual({ publicSignup: false });
    const privateServer = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await privateServer.ready();
    github.select({
      ...friend,
      login: "renamed-friend",
      email: "renamed@example.test",
      verified: false,
    });
    await githubSignIn(page, installation.url);
    await expect(page).toHaveURL(friendWorkspace);
    await expect(
      page.getByRole("heading", { name: "Personal Workspace" }),
    ).toBeVisible();
  } finally {
    await github.close();
  }
});

test("confirmation binds the account shown when the operator decides to claim", async ({
  installation,
  page,
  context,
}) => {
  const code = await issueSetup(installation);
  const github = await githubFixture(installation.url);
  try {
    await github.intercept(context);
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    );
    await server.ready();
    await reachConfirmation(page, installation.url, code);
    await expect(page.getByText(operator.email, { exact: true })).toBeVisible();

    const second = await context.newPage();
    github.select(friend);
    await reachConfirmation(second, installation.url, code);
    await expect(second.getByText(friend.email, { exact: true })).toBeVisible();

    await page
      .getByRole("button", { name: "Confirm Installation Operator" })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "GitHub account has changed",
    );
    expect((await installation.status()).setup).toBe("required");
    await second
      .getByRole("button", { name: "Confirm Installation Operator" })
      .click();
    await expect(second).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/);
    await expect(second.getByText(friend.email, { exact: true })).toBeVisible();
    await expect(
      second.getByText("Installation Operator", { exact: true }),
    ).toBeVisible();
  } finally {
    await github.close();
  }
});

test("the stopped CLI replaces proof and expired continuations cannot complete setup", async ({
  installation,
  page,
  context,
}) => {
  await installation.advanceClock(0);
  const oldCode = await issueSetup(installation, "old-proof");
  const github = await githubFixture(installation.url);
  try {
    await github.intercept(context);
    const args = serveArguments(installation);
    const server = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await server.ready();
    const onlineIssue = await installation
      .launch([
        "operator",
        "setup",
        "--data-dir",
        installation.dataDir,
        "--output",
        join(installation.directory, "online-proof"),
        "--json",
      ])
      .result();
    expect(onlineIssue.code).toBe(1);
    expect(JSON.parse(onlineIssue.stderr).error.code).toBe("INSTALLATION_BUSY");
    await reachConfirmation(page, installation.url, oldCode);
    await server.stop();

    const replacement = await issueSetup(installation, "replacement-proof");
    const restarted = installation.launch(
      args,
      false,
      undefined,
      github.environment,
    );
    await restarted.ready();
    const replaced = await submitConfirmation(
      page.request,
      installation.url,
      operator.id,
    );
    expect(replaced.status()).toBe(400);
    const setupUrl = `${installation.url}/api/identity/setup`;
    const previousCode = await page.request.post(setupUrl, {
      headers: browserHeaders(installation.url),
      data: { code: oldCode },
    });
    expect(previousCode.status()).toBe(400);

    await reachConfirmation(page, installation.url, replacement);
    await installation.advanceClock(15 * 60 * 1000 + 1);
    const expired = await submitConfirmation(
      page.request,
      installation.url,
      operator.id,
    );
    expect(expired.status()).toBe(400);
    const expiredCode = await page.request.post(setupUrl, {
      headers: browserHeaders(installation.url),
      data: { code: replacement },
    });
    expect(expiredCode.status()).toBe(400);
    expect((await installation.status()).setup).toBe("required");
  } finally {
    await github.close();
  }
});

test("setup rejects a different browser and only one racing confirmation can claim", async ({
  installation,
  browser,
  page,
  context,
}) => {
  const code = await issueSetup(installation);
  const github = await githubFixture(installation.url);
  const second = await browser.newContext();
  try {
    await github.intercept(context);
    await github.intercept(second);
    const server = installation.launch(
      serveArguments(installation),
      false,
      undefined,
      github.environment,
    );
    await server.ready();
    const { url } = installation;
    const headers = browserHeaders(url);
    const setupUrl = `${url}/api/identity/setup`;
    for (const path of [
      "/api/auth/sign-in/social",
      "/api/auth/sign-up/email",
      "/api/owner/setup",
    ]) {
      const raw = await page.request.post(url + path, { headers, data: {} });
      expect(raw.status()).toBe(404);
    }
    const unsigned = await submitConfirmation(page.request, url, operator.id);
    expect(unsigned.status()).toBe(401);
    const crossOrigin = await page.request.post(setupUrl, {
      headers: { ...headers, Origin: "https://elsewhere.example" },
      data: { code },
    });
    expect(crossOrigin.status()).toBe(403);

    const started = await page.request.post(setupUrl, {
      headers,
      data: { code },
    });
    expect(started.status()).toBe(200);
    const body = await started.text();
    expect(body).not.toContain(code);
    const authorization = githubAuthorizationSchema.parse(JSON.parse(body));
    const upstream = await github.authorize(new URL(authorization.url));
    const callback = upstream.headers.get("location");
    if (!callback) {
      throw new Error("Expected a GitHub authorization redirect.");
    }
    // Transfer only the library's state cookie to isolate Patchbay's browser proof.
    const currentCookies = await context.cookies(url);
    const otherCookies = currentCookies.filter((cookie) => {
      return !cookie.name.includes("operator-setup");
    });
    await second.addCookies(otherCookies);
    const transferred = await second.request.get(callback, { maxRedirects: 0 });
    expect(transferred.status()).toBe(303);
    expect(transferred.headers().location).toBe("/setup?github=failed");
    expect(github.tokenExchanges).toBe(1);
    expect((await installation.status()).setup).toBe("required");
    await second.clearCookies();

    await reachConfirmation(page, url, code);
    const secondPage = await second.newPage();
    github.select(friend);
    await reachConfirmation(secondPage, url, code);

    const results = await Promise.all([
      submitConfirmation(page.request, url, operator.id),
      submitConfirmation(secondPage.request, url, friend.id),
    ]);
    expect(results.map((result) => result.status()).sort()).toEqual([200, 409]);
    expect((await installation.status()).setup).toBe("complete");
    for (const [index, candidate] of [page, secondPage].entries()) {
      await candidate.goto(`${url}/workspaces`);
      await expect(
        candidate.getByRole("heading", { name: "Personal Workspace" }),
      ).toBeVisible();
      const assigned = results[index]?.status() === 200 ? 1 : 0;
      await expect(
        candidate.getByText("Installation Operator", { exact: true }),
      ).toHaveCount(assigned);
    }
    const replay = await page.request.post(setupUrl, {
      headers,
      data: { code },
    });
    expect(replay.status()).toBe(409);
  } finally {
    await second.close();
    await github.close();
  }
});

test("collaborative mode is explicit and its startup validates credentials and dashboard origin", async ({
  installation,
}) => {
  const owner = await createInstallation();
  try {
    const setup = await owner.setupOwner(
      "owner@example.test",
      "An established Owner password.",
    );
    expect(setup.code).toBe(0);
    const refused = await owner
      .launch([
        "operator",
        "setup",
        "--data-dir",
        owner.dataDir,
        "--output",
        join(owner.directory, "cannot-convert"),
        "--json",
      ])
      .result();
    expect(refused.code).toBe(1);
    expect(JSON.parse(refused.stderr).error.code).toBe("INSTALLATION_MODE");
    const unchanged = owner.serve();
    await unchanged.ready();
    expect(await owner.status()).toMatchObject({ setup: "complete" });
    expect((await owner.status()).mode).toBeUndefined();
  } finally {
    await owner.dispose();
  }

  const code = await issueSetup(installation);
  const ownerSetup = await installation.setupOwner(
    "owner@example.test",
    "A different long Owner password.",
  );
  expect(ownerSetup.code).toBe(1);
  expect(JSON.parse(ownerSetup.stderr).error.code).toBe("INSTALLATION_MODE");
  const args = serveArguments(installation);
  const credentials = {
    PATCHBAY_GITHUB_CLIENT_ID: "test-client",
    PATCHBAY_GITHUB_CLIENT_SECRET: "never-print-this-test-secret",
  };
  for (const [arguments_, environment] of [
    [args, {}],
    [
      args,
      { PATCHBAY_GITHUB_CLIENT_ID: credentials.PATCHBAY_GITHUB_CLIENT_ID },
    ],
    [
      args,
      {
        PATCHBAY_GITHUB_CLIENT_SECRET:
          credentials.PATCHBAY_GITHUB_CLIENT_SECRET,
      },
    ],
    [args.slice(0, -2), credentials],
    [[...args.slice(0, -1), "http://dashboard.example"], credentials],
  ] as const) {
    const result = await installation
      .launch([...arguments_], false, undefined, environment)
      .result();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe("CONFIG_INVALID");
    expect(result.stdout + result.stderr).not.toContain(
      credentials.PATCHBAY_GITHUB_CLIENT_SECRET,
    );
  }

  const https = "https://dashboard.example";
  const server = installation.launch(
    [...args.slice(0, -1), https],
    false,
    undefined,
    credentials,
  );
  const start = () => {
    return httpRequest(`${installation.url}/api/identity/setup`, {
      method: "POST",
      headers: { ...browserHeaders(https), Host: "dashboard.example" },
      body: JSON.stringify({ code }),
    });
  };
  await expect
    .poll(async () => {
      const response = await httpRequest(`${installation.url}/health/ready`, {
        headers: { Host: "dashboard.example" },
      }).catch(() => null);
      return response?.status;
    })
    .toBe(200);
  const aliased = await fetch(`${installation.url}/api/installation/status`);
  expect(aliased.status).toBe(403);
  const authorized = await start();
  expect(authorized.status).toBe(200);
  const cookies = authorized.headers.getSetCookie();
  expect(cookies).toEqual(
    expect.arrayContaining([
      expect.stringMatching(
        /^__Host-patchbay-operator-setup=.*HttpOnly.*Secure.*SameSite=Lax/i,
      ),
    ]),
  );
  expect(cookies.join(";")).not.toContain("Domain=");
  const body: unknown = await authorized.json();
  const authorization = githubAuthorizationSchema.parse(body);
  expect(new URL(authorization.url).searchParams.get("redirect_uri")).toBe(
    `${https}/api/auth/callback/github`,
  );
  expect(server.output().stderr).not.toContain(
    credentials.PATCHBAY_GITHUB_CLIENT_SECRET,
  );
  await server.stop();
  const legacyBackup = await installation
    .launch(
      [
        "backup",
        "export",
        "--data-dir",
        installation.dataDir,
        "--output",
        join(installation.directory, "owner-backup.pby"),
        "--backup-secret-stdin",
        "--json",
      ],
      false,
      "A fixture-only backup passphrase.",
    )
    .result();
  expect(legacyBackup.code).toBe(1);
  expect(JSON.parse(legacyBackup.stderr).error.code).toBe("INSTALLATION_MODE");
});
