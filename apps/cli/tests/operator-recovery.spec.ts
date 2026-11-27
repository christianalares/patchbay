import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  githubAuthorizationSchema,
  personalShortcutPrefix,
  suggestShortcutPrefix,
  workspaceIdSchema,
} from "@patchbay/contracts";
import type { APIRequestContext, Page } from "@playwright/test";
import { friend, githubFixture, operator } from "./github-fixture.js";
import {
  type createInstallation,
  expect,
  installationCliPath,
  test,
} from "./installation.js";

type Installation = Awaited<ReturnType<typeof createInstallation>>;
type GitHubFixture = Awaited<ReturnType<typeof githubFixture>>;

function serve(installation: Installation, github: GitHubFixture) {
  return installation.launch(
    [
      "serve",
      "--data-dir",
      installation.dataDir,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
    ],
    false,
    undefined,
    github.environment,
  );
}

function issueProof(
  installation: Installation,
  command: "setup" | "recover",
  ...args: string[]
) {
  return installation
    .launch([
      "operator",
      command,
      "--data-dir",
      installation.dataDir,
      "--json",
      ...args,
    ])
    .result();
}

async function setPublicSignup(
  installation: Installation,
  setting: "on" | "off",
) {
  const result = await installation
    .launch([
      "operator",
      "signup",
      "--data-dir",
      installation.dataDir,
      "--public-signup",
      setting,
      "--json",
    ])
    .result();
  expect(result.code, result.stderr).toBe(0);
}

async function deliverProof(
  installation: Installation,
  command: "setup" | "recover",
  filename: string,
) {
  const path = join(installation.directory, filename);
  const result = await issueProof(installation, command, "--output", path);
  expect(result.code, result.stderr).toBe(0);
  const code = (await readFile(path, "utf8")).trim();
  expect(code).toMatch(
    new RegExp(`^pb_operator_${command}_[A-Za-z0-9_-]{43}$`),
  );
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  expect(result.stdout + result.stderr).not.toContain(code);
  return code;
}

function browserHeaders(origin: string) {
  return {
    Origin: origin,
    "Content-Type": "application/json",
    "X-Patchbay-Request": "1",
  };
}

function submitCode(
  client: APIRequestContext,
  origin: string,
  code: string,
  purpose: "setup" | "recovery" = "recovery",
) {
  return client.post(`${origin}/api/identity/${purpose}`, {
    headers: browserHeaders(origin),
    data: { code },
  });
}

function confirmRecovery(
  client: APIRequestContext,
  origin: string,
  accountId: number,
) {
  return client.post(`${origin}/api/identity/confirm-recovery`, {
    headers: browserHeaders(origin),
    data: { githubAccountId: String(accountId) },
  });
}

async function recoveryCallback(
  client: APIRequestContext,
  origin: string,
  code: string,
  github: GitHubFixture,
) {
  const started = await submitCode(client, origin, code);
  expect(started.status()).toBe(200);
  expect(started.headers()["cache-control"]).toBe("no-store");
  const publicBody = await started.text();
  expect(publicBody).not.toContain(code);
  const { url } = githubAuthorizationSchema.parse(JSON.parse(publicBody));
  const authorized = await github.authorize(new URL(url));
  const callback = authorized.headers.get("location");
  if (!callback) {
    throw new Error("Expected a GitHub authorization redirect.");
  }
  expect(callback).not.toContain(code);
  return callback;
}

async function startProofPage(
  page: Page,
  origin: string,
  purpose: "setup" | "recovery",
  code: string,
) {
  await page.goto(`${origin}/${purpose}`);
  const label = purpose === "setup" ? "Setup code" : "Recovery code";
  await page.getByLabel(label, { exact: true }).fill(code);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await expect(
    page.getByRole("heading", { name: "Confirm Installation Operator" }),
  ).toBeVisible();
}

async function confirmInBrowser(page: Page) {
  await page
    .getByRole("button", { name: "Confirm Installation Operator" })
    .click();
  await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { name: "Personal Workspace" }),
  ).toBeVisible();
  await expect(
    page.getByText("Installation Operator", { exact: true }),
  ).toBeVisible();
  return page.url();
}

async function createWorkspace(page: Page, origin: string, name: string) {
  const response = await page.request.post(`${origin}/api/workspaces`, {
    headers: browserHeaders(origin),
    data: { name },
  });
  expect(response.status()).toBe(201);
  const created: unknown = await response.json();
  const { id } = workspaceIdSchema.parse(created);
  return {
    id,
    kind: "shared",
    name,
    role: "owner",
    shortcutPrefix: suggestShortcutPrefix(name),
  };
}

test("private stopped-server recovery rotates installation authority and leaves both Users' Workspaces intact", async ({
  installation,
  browser,
  page,
  context,
}) => {
  const { url } = installation;
  const setup = await deliverProof(installation, "setup", "setup-proof");
  const github = await githubFixture(url);
  const replacementContext = await browser.newContext();
  const ordinaryContext = await browser.newContext();
  try {
    await github.intercept(context);
    await github.intercept(replacementContext);
    await github.intercept(ordinaryContext);
    const server = serve(installation, github);
    await server.ready();
    await startProofPage(page, url, "setup", setup);
    const formerPersonal = await confirmInBrowser(page);
    const shared = await createWorkspace(page, url, "Original Studio");
    const formerWorkspaces = await page.request.get(`${url}/api/workspaces`);
    expect(formerWorkspaces.status()).toBe(200);
    const saved = await formerWorkspaces.json();
    const { kind: _kind, ...summary } = shared;
    expect(saved.shared).toEqual([summary]);

    const signup = `${url}/api/installation/public-signup`;
    const headers = browserHeaders(url);
    const enabled = await page.request.patch(signup, {
      headers,
      data: { publicSignup: true },
    });
    expect(enabled.status()).toBe(200);
    expect(await enabled.json()).toEqual({ publicSignup: true });

    const anonymous = await ordinaryContext.request.patch(signup, {
      headers,
      data: { publicSignup: false },
    });
    expect(anonymous.status()).toBe(401);
    const crossOrigin = await page.request.patch(signup, {
      headers: browserHeaders("https://elsewhere.example"),
      data: { publicSignup: false },
    });
    expect(crossOrigin.status()).toBe(403);
    const missingMarker = await page.request.patch(signup, {
      headers: { Origin: url },
      data: { publicSignup: false },
    });
    expect(missingMarker.status()).toBe(403);
    for (const data of [
      { publicSignup: "off" },
      { publicSignup: false, userId: operator.id },
    ]) {
      const invalid = await page.request.patch(signup, { headers, data });
      expect(invalid.status()).toBe(400);
    }

    const ordinary = await ordinaryContext.newPage();
    const workspaceOwner = {
      id: 789,
      login: "studio-owner",
      email: "studio-owner@example.test",
    };
    github.select(workspaceOwner);
    await ordinary.goto(`${url}/login`);
    await ordinary.getByRole("button", { name: "Sign in with GitHub" }).click();
    await expect(
      ordinary.getByText(workspaceOwner.email, { exact: true }),
    ).toBeVisible();
    const ordinaryShared = await createWorkspace(
      ordinary,
      url,
      "Another Studio",
    );
    const ordinaryDenied = await ordinary.request.patch(signup, {
      headers,
      data: { publicSignup: false },
    });
    expect(ordinaryDenied.status()).toBe(403);
    const disabled = await page.request.patch(signup, {
      headers,
      data: { publicSignup: false },
    });
    expect(disabled.status()).toBe(200);
    expect(await disabled.json()).toEqual({ publicSignup: false });

    const runningPath = join(installation.directory, "running-proof");
    const running = await issueProof(
      installation,
      "recover",
      "--output",
      runningPath,
    );
    expect(running.code).toBe(1);
    expect(JSON.parse(running.stderr).error.code).toBe("INSTALLATION_BUSY");
    await expect(stat(runningPath)).rejects.toMatchObject({ code: "ENOENT" });
    await server.stop();

    const withoutOutput = await issueProof(installation, "recover");
    expect(withoutOutput.code).toBe(1);
    expect(JSON.parse(withoutOutput.stderr).error.code).toBe(
      "SECRET_OUTPUT_REQUIRED",
    );
    const recovery = await deliverProof(
      installation,
      "recover",
      "replacement-proof",
    );

    const restarted = serve(installation, github);
    await restarted.ready();
    const replacement = await replacementContext.newPage();
    github.select(friend);
    await replacement.goto(`${url}/login`);
    await replacement
      .getByRole("button", { name: "Sign in with GitHub" })
      .click();
    await expect(replacement.getByRole("alert")).toContainText(
      "Public signup is closed",
    );
    const recoveryLink = replacement.getByRole("link", {
      name: "Recover Installation Operator access",
    });
    await expect(recoveryLink).toHaveAttribute("href", "/recovery");
    await startProofPage(replacement, url, "recovery", recovery);
    await expect(
      replacement.getByText(friend.email, { exact: true }),
    ).toBeVisible();
    const replacementPersonal = await confirmInBrowser(replacement);
    expect(replacementPersonal).not.toBe(formerPersonal);
    const formerDenied = await page.request.patch(signup, {
      headers,
      data: { publicSignup: true },
    });
    expect(formerDenied.status()).toBe(403);
    expect((await formerDenied.json()).error.code).toBe("FORBIDDEN");
    const replacementEnabled = await replacement.request.patch(signup, {
      headers,
      data: { publicSignup: true },
    });
    expect(replacementEnabled.status()).toBe(200);
    expect(await replacementEnabled.json()).toEqual({ publicSignup: true });
    const stillOrdinary = await ordinary.request.patch(signup, {
      headers,
      data: { publicSignup: false },
    });
    expect(stillOrdinary.status()).toBe(403);

    await page.reload();
    await expect(page).toHaveURL(formerPersonal);
    await expect(page.getByText(operator.email, { exact: true })).toBeVisible();
    await expect(
      page.getByText("Installation Operator", { exact: true }),
    ).toHaveCount(0);

    const retained = await page.request.get(`${url}/api/workspaces`);
    expect(retained.status()).toBe(200);
    expect(await retained.json()).toEqual(saved);
    const ordinaryRetained = await ordinary.request.get(
      `${url}/api/workspaces/${ordinaryShared.id}`,
    );
    expect(ordinaryRetained.status()).toBe(200);
    expect(await ordinaryRetained.json()).toEqual(ordinaryShared);
    const endpoint = `${url}/api/workspaces/${shared.id}`;
    const owned = await page.request.patch(endpoint, {
      headers: browserHeaders(url),
      data: { name: "Still Original" },
    });
    expect(owned.status()).toBe(200);
    expect(await owned.json()).toEqual({ ...shared, name: "Still Original" });
    const replacementWorkspaces = await replacement.request.get(
      `${url}/api/workspaces`,
    );
    expect(replacementWorkspaces.status()).toBe(200);
    expect(await replacementWorkspaces.json()).toEqual({
      personal: {
        id: new URL(replacementPersonal).pathname.split("/").at(-1),
        kind: "personal",
        name: "Personal Workspace",
        shortcutPrefix: personalShortcutPrefix,
      },
      shared: [],
    });
    expect((await replacement.request.get(formerPersonal)).status()).toBe(404);
    expect((await replacement.request.get(endpoint)).status()).toBe(404);
    expect(
      (
        await replacement.request.patch(endpoint, {
          headers: browserHeaders(url),
          data: { name: "Unauthorized rename" },
        })
      ).status(),
    ).toBe(404);

    await restarted.stop();
    const again = serve(installation, github);
    await again.ready();
    await replacement.reload();
    await expect(replacement).toHaveURL(replacementPersonal);
    await expect(
      replacement.getByText("Installation Operator", { exact: true }),
    ).toBeVisible();
    const signupProbe = {
      id: 890,
      login: "new-user",
      email: "new-user@example.test",
    };
    github.select(signupProbe);
    await ordinary.getByRole("button", { name: "Sign out" }).click();
    await ordinary.getByRole("button", { name: "Sign in with GitHub" }).click();
    await expect(
      ordinary.getByText(signupProbe.email, { exact: true }),
    ).toBeVisible();
    github.select(operator);
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("button", { name: "Sign in with GitHub" }).click();
    await expect(page).toHaveURL(formerPersonal);
    await expect(page.getByText(operator.email, { exact: true })).toBeVisible();
    await expect(
      page.getByText("Installation Operator", { exact: true }),
    ).toHaveCount(0);
    expect((await page.request.get(endpoint)).status()).toBe(200);
    expect(restarted.output().stdout + restarted.output().stderr).not.toContain(
      recovery,
    );
  } finally {
    await ordinaryContext.close();
    await replacementContext.close();
    await github.close();
  }
});

test("a revoked recovery confirmation session returns to sign-in", async ({
  installation,
  browser,
  context,
  page,
}) => {
  const { url } = installation;
  const setup = await deliverProof(installation, "setup", "setup-proof");
  const github = await githubFixture(url);
  try {
    await github.intercept(context);
    const original = serve(installation, github);
    await original.ready();
    await startProofPage(page, url, "setup", setup);
    await confirmInBrowser(page);
    await original.stop();

    const recovery = await deliverProof(
      installation,
      "recover",
      "revoked-session",
    );
    const restarted = serve(installation, github);
    await restarted.ready();
    github.select(friend);
    await startProofPage(page, url, "recovery", recovery);
    const accountEmail = page.getByText(friend.email, { exact: true });
    await expect(accountEmail).toBeVisible();

    // Revoke the session without changing the cookies in the open confirmation tab.
    const signOutContext = await browser.newContext({
      storageState: await context.storageState(),
    });
    try {
      const signedOut = await signOutContext.request.post(
        `${url}/api/identity/logout`,
        {
          headers: browserHeaders(url),
          data: {},
        },
      );
      expect(signedOut.status()).toBe(200);
    } finally {
      await signOutContext.close();
    }

    const confirmation = page.waitForResponse(
      `${url}/api/identity/confirm-recovery`,
    );
    await page
      .getByRole("button", { name: "Confirm Installation Operator" })
      .click();
    expect((await confirmation).status()).toBe(401);
    await expect(page).toHaveURL(`${url}/login`);
    await expect(
      page.getByRole("heading", { name: "Sign in to Patchbay" }),
    ).toBeVisible();
    await expect(accountEmail).toHaveCount(0);
  } finally {
    await github.close();
  }
});

test("only a browser and its bound GitHub account can complete recovery, and two confirmations consume one proof", async ({
  installation,
  browser,
  context,
  page,
}) => {
  const { url } = installation;
  const setup = await deliverProof(installation, "setup", "setup-proof");
  const github = await githubFixture(url);
  const other = await browser.newContext();
  try {
    await setPublicSignup(installation, "on");
    await github.intercept(context);
    await github.intercept(other);
    const original = serve(installation, github);
    await original.ready();
    await startProofPage(page, url, "setup", setup);
    await confirmInBrowser(page);
    const second = await other.newPage();
    github.select(friend);
    await second.goto(`${url}/login`);
    await second.getByRole("button", { name: "Sign in with GitHub" }).click();
    await expect(second.getByText(friend.email, { exact: true })).toBeVisible();
    const existingPersonal = second.url();
    await expect(
      second.getByText("Installation Operator", { exact: true }),
    ).toHaveCount(0);
    const existingShared = await createWorkspace(second, url, "Friend Studio");
    await other.clearCookies();
    await original.stop();

    await setPublicSignup(installation, "off");
    const recovery = await deliverProof(installation, "recover", "race-proof");
    const server = serve(installation, github);
    await server.ready();
    const exchanges = github.tokenExchanges;
    const callback = await recoveryCallback(
      page.request,
      url,
      recovery,
      github,
    );
    const stateCookies = (await context.cookies(url)).filter((cookie) => {
      return (
        !cookie.name.includes("operator-setup") &&
        !cookie.name.includes("session")
      );
    });
    await other.addCookies(stateCookies);
    const wrongBrowser = await other.request.get(callback, { maxRedirects: 0 });
    expect(wrongBrowser.status()).toBe(303);
    expect(wrongBrowser.headers().location).toBe("/recovery?github=failed");
    expect(github.tokenExchanges).toBe(exchanges + 1);
    expect(
      (await confirmRecovery(other.request, url, friend.id)).status(),
    ).toBe(401);
    await other.clearCookies();

    // A regular sign-in in the initiating browser does not inherit its recovery flow.
    github.select(operator);
    await page.goto(`${url}/login`);
    await page.getByRole("button", { name: "Sign in with GitHub" }).click();
    await expect(
      page.getByText("Installation Operator", { exact: true }),
    ).toBeVisible();
    expect(
      (await confirmRecovery(page.request, url, operator.id)).status(),
    ).toBe(400);
    await startProofPage(page, url, "recovery", recovery);
    const unchanged = await confirmRecovery(page.request, url, operator.id);
    expect(unchanged.status()).toBe(409);
    expect((await unchanged.json()).error.code).toBe(
      "OPERATOR_ACCOUNT_UNCHANGED",
    );

    github.select(friend);
    await startProofPage(second, url, "recovery", recovery);
    const sameBrowserTab = await context.newPage();
    await startProofPage(sameBrowserTab, url, "recovery", recovery);
    await page
      .getByRole("button", { name: "Confirm Installation Operator" })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "The GitHub account has changed",
    );
    const [left, right] = await Promise.all([
      confirmRecovery(sameBrowserTab.request, url, friend.id),
      confirmRecovery(second.request, url, friend.id),
    ]);
    expect([left.status(), right.status()].sort()).toEqual([200, 400]);
    expect((await submitCode(page.request, url, recovery)).status()).toBe(400);
    expect(
      (await confirmRecovery(second.request, url, friend.id)).status(),
    ).toBe(400);
    await second.goto(`${url}/workspaces`);
    await expect(second).toHaveURL(existingPersonal);
    await expect(
      second.getByText("Installation Operator", { exact: true }),
    ).toBeVisible();
    const owned = await second.request.get(
      `${url}/api/workspaces/${existingShared.id}`,
    );
    expect(owned.status()).toBe(200);
    expect(await owned.json()).toEqual(existingShared);
  } finally {
    await other.close();
    await github.close();
  }
});

test("recovery checks private installation data, purpose, delivery, replacement and expiry across restarts", async ({
  installation,
  browser,
  context,
  page,
}) => {
  const { url } = installation;
  const now = Date.now();
  const lifetime = 15 * 60 * 1000;
  await installation.freezeClock(now);
  const setup = await deliverProof(installation, "setup", "setup-proof");
  const github = await githubFixture(url);
  const other = await browser.newContext();
  const output = join(installation.directory, "first-recovery");
  try {
    const premature = await issueProof(
      installation,
      "recover",
      "--output",
      output,
    );
    expect(premature.code).toBe(1);
    expect(JSON.parse(premature.stderr).error.code).toBe("SETUP_REQUIRED");
    await expect(stat(output)).rejects.toMatchObject({ code: "ENOENT" });
    await github.intercept(context);
    await github.intercept(other);
    const original = serve(installation, github);
    await original.ready();
    expect((await submitCode(page.request, url, setup)).status()).toBe(409);
    await startProofPage(page, url, "setup", setup);
    const currentPersonal = await confirmInBrowser(page);
    await original.stop();

    const key = join(installation.dataDir, "installation.key");
    const savedKey = join(installation.directory, "saved-key");
    await rename(key, savedKey);
    try {
      await writeFile(key, Buffer.alloc(32, 42), { mode: 0o600 });
      const mismatched = await issueProof(
        installation,
        "recover",
        "--output",
        output,
      );
      expect(mismatched.code).toBe(1);
      expect(JSON.parse(mismatched.stderr).error.code).toBe("KEY_UNAVAILABLE");
      await expect(stat(output)).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await rename(savedKey, key);
    }

    const first = await deliverProof(installation, "recover", "first-recovery");
    const restarted = serve(installation, github);
    await restarted.ready();
    const crossOrigin = await page.request.post(
      `${url}/api/identity/recovery`,
      {
        headers: browserHeaders("https://elsewhere.example"),
        data: { code: first },
      },
    );
    expect(crossOrigin.status()).toBe(403);
    expect((await submitCode(page.request, url, "")).status()).toBe(400);
    expect((await submitCode(page.request, url, setup)).status()).toBe(400);
    expect((await submitCode(page.request, url, first, "setup")).status()).toBe(
      409,
    );
    github.select(friend);
    const replacement = await other.newPage();
    await startProofPage(replacement, url, "recovery", first);
    const wrongConfirmation = await replacement.request.post(
      `${url}/api/identity/confirm-operator`,
      {
        headers: browserHeaders(url),
        data: { githubAccountId: String(friend.id) },
      },
    );
    expect(wrongConfirmation.status()).toBe(409);

    await restarted.stop();
    const outputExists = await issueProof(
      installation,
      "recover",
      "--output",
      output,
    );
    expect(outputExists.code).toBe(1);
    expect(JSON.parse(outputExists.stderr).error.code).toBe(
      "RECOVERY_OUTPUT_FAILED",
    );
    expect((await readFile(output, "utf8")).trim()).toBe(first);
    const preserved = serve(installation, github);
    await preserved.ready();
    await replacement.reload();
    await expect(
      replacement.getByText(friend.email, { exact: true }),
    ).toBeVisible();
    await preserved.stop();

    const terminal = await installation
      .launch(
        [
          fileURLToPath(new URL("./fixtures/pty-command.py", import.meta.url)),
          process.execPath,
          installationCliPath,
          "operator",
          "recover",
          "--data-dir",
          installation.dataDir,
        ],
        false,
        undefined,
        {},
        "/usr/bin/python3",
      )
      .result();
    expect(terminal.code, terminal.stderr).toBe(0);
    const delivered = terminal.stdout.match(
      /pb_operator_recover_[A-Za-z0-9_-]{43}/g,
    );
    expect(delivered).toHaveLength(1);
    const next = delivered?.[0];
    if (!next) {
      throw new Error("Expected a private recovery code in the terminal.");
    }
    expect(terminal.stderr).not.toContain(next);
    expect(terminal.stdout).toContain("Private recovery code (shown once)");
    expect(terminal.stdout).toContain(new Date(now + lifetime).toISOString());
    const latest = serve(installation, github);
    await latest.ready();
    expect(
      (await confirmRecovery(replacement.request, url, friend.id)).status(),
    ).toBe(400);
    expect((await submitCode(page.request, url, first)).status()).toBe(400);
    await installation.advanceClock(lifetime - 1);
    await startProofPage(replacement, url, "recovery", next);
    const delayedCallback = await recoveryCallback(
      page.request,
      url,
      next,
      github,
    );
    await installation.advanceClock(1);
    expect(
      (await confirmRecovery(replacement.request, url, friend.id)).status(),
    ).toBe(400);
    const expiredCallback = await page.request.get(delayedCallback, {
      maxRedirects: 0,
    });
    expect(expiredCallback.status()).toBe(303);
    expect(expiredCallback.headers().location).toBe("/recovery?github=failed");
    expect((await submitCode(page.request, url, next)).status()).toBe(400);
    await installation.advanceClock(5 * 60 * 1000 + 1);
    for (let attempt = 0; attempt < 10; attempt++) {
      expect((await submitCode(page.request, url, next)).status()).toBe(400);
    }
    const throttled = await submitCode(page.request, url, next);
    expect(throttled.status()).toBe(429);
    expect(throttled.headers()["retry-after"]).toBe("300");
    await page.goto(currentPersonal);
    await expect(
      page.getByText("Installation Operator", { exact: true }),
    ).toBeVisible();
  } finally {
    await other.close();
    await github.close();
  }
});
