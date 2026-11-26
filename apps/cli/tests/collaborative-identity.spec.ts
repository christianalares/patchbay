import { readFile, stat } from "node:fs/promises";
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
  const code = (await readFile(output, "utf8")).trim();
  expect((await stat(output)).mode & 0o777).toBe(0o600);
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
    expect(await started.text()).not.toContain(code);
    const authorization = githubAuthorizationSchema.parse(await started.json());
    const upstream = await github.authorize(new URL(authorization.url));
    const callback = upstream.headers.get("location");
    if (!callback) {
      throw new Error("Expected a GitHub authorization redirect.");
    }
    // Transfer only the library's state cookie to isolate Patchbay's browser proof.
    const otherCookies = (await context.cookies(url)).filter((cookie) => {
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
  const start = () =>
    httpRequest(`${installation.url}/api/identity/setup`, {
      method: "POST",
      headers: { ...browserHeaders(https), Host: "dashboard.example" },
      body: JSON.stringify({ code }),
    });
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
  const authorization = githubAuthorizationSchema.parse(
    await authorized.json(),
  );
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
