import { chmod, readFile, rename, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { controlledClient } from "./consumer-client.js";
import { expect, test } from "./installation.js";
import { browserHeaders, identifier, issue } from "./management.js";
import { updateRpc } from "./provider-updates.js";
import { slackHarness } from "./slack-session.js";

test("Slack's alternate browser setup imports one explicit private CLI profile without app registration", async ({
  installation,
  page,
}, testInfo) => {
  const h = await slackHarness(installation);
  try {
    const unauthenticated = await fetch(
      `${installation.url}/api/management/v1/slack-cli/profiles`,
    );
    expect(unauthenticated.status).toBe(401);
    const profiles = await h.request("slack-cli/profiles");
    expect(profiles.status).toBe(200);
    expect(profiles.body.profiles).toHaveLength(1);
    expect(JSON.stringify(profiles.body)).not.toContain("canary");
    await h.writeProfiles(" changed");
    const stale = await h.request("slack-cli/connect", {
      profile: "work",
      sourceRevision: profiles.body.revision,
      name: "Slack Work",
    });
    expect(stale.body.error.code).toBe("SLACK_SELECTION_CHANGED");
    expect(h.upstream.calls).toHaveLength(0);
    await page.context().addCookies(
      h.cookie.split("; ").map((pair) => {
        const at = pair.indexOf("=");
        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        };
      }),
    );
    await page.goto(`${installation.url}/connections/new`);
    await page.getByRole("link", { name: "Slack", exact: true }).click();
    await page.getByText("Other Slack setup methods", { exact: true }).click();
    await page
      .getByRole("link", {
        name: "Use an existing browser session",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("heading", { name: "Connect Slack", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toContainText(
      "No developer app or channel bot",
    );
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Selected Slack Work");
    await page
      .getByRole("button", { name: "Connect selected workspace", exact: true })
      .click();
    expect(h.upstream.calls).toHaveLength(0);
    await page.getByLabel("Slack workspace and user", { exact: true }).click();
    await page.getByRole("option", { name: /Controlled Work/ }).click();
    await page
      .getByRole("button", {
        name: "Refresh signed-in workspaces",
        exact: true,
      })
      .click();
    await expect(
      page.getByLabel("Slack workspace and user", { exact: true }),
    ).toContainText("Choose a signed-in workspace");
    await page.getByLabel("Slack workspace and user", { exact: true }).click();
    await page.getByRole("option", { name: /Controlled Work/ }).click();
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Selected Slack Work");
    await page.screenshot({
      path: testInfo.outputPath("slack-browser-setup.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Connect selected workspace", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Refresh tools", exact: true }),
    ).toBeVisible();
    const saved = await h.request("connections");
    expect(saved.body).toHaveLength(1);
    expect(saved.body[0]).toMatchObject({
      name: "Selected Slack Work",
      adapter: "slack-browser",
      sourceIdentity: "slack:T12345678/U12345678",
    });
    expect(h.upstream.calls.map((call) => call.method)).toEqual(["auth.test"]);
    expect(JSON.stringify(saved.body)).not.toContain("canary");
  } finally {
    await h.close();
  }
});

test("Slack profile intake rejects shared, symlinked, oversized and deep stores", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  try {
    await chmod(h.profileFile, 0o644);
    expect((await h.request("slack-cli/profiles")).body.error.code).toBe(
      "SLACK_CLI_UNAVAILABLE",
    );
    await chmod(h.profileFile, 0o600);
    await rename(h.profileFile, `${h.profileFile}.real`);
    await symlink(`${h.profileFile}.real`, h.profileFile);
    expect((await h.request("slack-cli/profiles")).body.error.code).toBe(
      "SLACK_CLI_UNAVAILABLE",
    );
    await rename(`${h.profileFile}.real`, h.profileFile);
    await writeFile(h.profileFile, " ".repeat(1024 * 1024 + 1));
    expect((await h.request("slack-cli/profiles")).body.error.code).toBe(
      "SLACK_CLI_UNAVAILABLE",
    );
    await writeFile(
      h.profileFile,
      `{"workspaces":${"[".repeat(40)}0${"]".repeat(40)}}`,
    );
    expect((await h.request("slack-cli/profiles")).body.error.code).toBe(
      "SLACK_CLI_UNAVAILABLE",
    );
    expect(h.upstream.calls).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("Slack verifies identity before persistence and reconnects the same principal across restart", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  try {
    h.upstream.controls.user = "UFOREIGN";
    const failed = await h.request("connections/slack-session", {
      ...h.upstream.session,
      name: "Wrong user",
    });
    expect(failed.body.error.code).toBe("SLACK_IDENTITY_MISMATCH");
    expect((await h.request("connections")).body).toEqual([]);
    h.upstream.controls.user = h.upstream.session.userId;
    const saved = await h.connect();
    const before = await h.request(`connections/${saved.id}`);
    expect(before.body.tools).toHaveLength(8);
    const foreign = await h.request("connections/slack-session", {
      ...h.upstream.session,
      userId: "UFOREIGN",
      name: "Foreign",
      id: saved.id,
      revision: saved.revision,
    });
    expect(foreign.body.error.code).toBe("SLACK_IDENTITY_MISMATCH");
    expect((await h.request(`connections/${saved.id}`)).body.revision).toBe(
      saved.revision,
    );
    h.upstream.controls.mode = "expired";
    const expired = await h.request("connections/slack-session", {
      ...h.upstream.session,
      name: "Failed replacement",
      id: saved.id,
      revision: saved.revision,
    });
    expect(expired.body.error.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect((await h.request(`connections/${saved.id}`)).body.revision).toBe(
      saved.revision,
    );
    h.upstream.controls.mode = "ok";
    const repaired = await h.request("connections/slack-session", {
      ...h.upstream.session,
      xoxc: "xoxc-new-session-credential-canary",
      name: "Reconnected",
      id: saved.id,
      revision: saved.revision,
    });
    expect(repaired.status).toBe(200);
    expect(repaired.body.id).toBe(saved.id);
    await h.restart();
    expect((await h.request(`connections/${saved.id}/probe`, {})).status).toBe(
      200,
    );
    expect(h.upstream.calls.at(-1)?.body.get("token")).toBe(
      "xoxc-new-session-credential-canary",
    );
    for (const filename of ["patchbay.sqlite", "patchbay.sqlite-wal"]) {
      const bytes = await readFile(join(installation.dataDir, filename));
      expect(bytes.includes(Buffer.from("session-credential-canary"))).toBe(
        false,
      );
      expect(bytes.includes(Buffer.from(h.upstream.session.xoxd))).toBe(false);
    }
  } finally {
    await h.close();
  }
});

test("Slack credentials cannot be redirected, moved to a foreign origin or installed through generic edits", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  try {
    for (const workspaceUrl of [
      "https://foreign.example",
      "https://app.slack.com",
      "https://team.slack.com/path",
      "https://name:password@team.slack.com",
      "https://team.slack.com:444",
    ]) {
      const result = await h.request("connections/slack-session", {
        ...h.upstream.session,
        workspaceUrl,
        name: "Invalid target",
      });
      expect(result.status).not.toBe(200);
    }
    expect(h.upstream.calls).toHaveLength(0);
    h.upstream.controls.mode = "redirect";
    const redirected = await h.request("connections/slack-session", {
      ...h.upstream.session,
      name: "Redirect",
    });
    expect(redirected.body.error.code).toBe("UPSTREAM_REDIRECT");
    expect(h.upstream.calls).toHaveLength(1);
    h.upstream.controls.mode = "ok";
    const saved = await h.connect();
    const changed = await h.request(
      `connections/${saved.id}`,
      {
        ...saved,
        credential: {
          type: "slack-session",
          secret: JSON.stringify(h.upstream.session),
        },
      },
      "PATCH",
    );
    expect(changed.status).not.toBe(200);
    expect(h.upstream.calls).toHaveLength(2);
  } finally {
    await h.close();
  }
});

test("Slack uses live consumer permissions, bounded fixed tools and one invocation per call", async ({
  installation,
  page,
}) => {
  test.setTimeout(90_000);
  const h = await slackHarness(installation);
  const client = await controlledClient(installation.url);
  try {
    const saved = await h.connect();
    const inspected = await h.request(`connections/${saved.id}`);
    const search = inspected.body.tools.find(
      (tool: { name: string }) => tool.name === "slack_search_messages",
    );
    const send = inspected.body.tools.find(
      (tool: { name: string }) => tool.name === "slack_send_message",
    );
    const group = await h.group("Slack consumers");
    const tokens = await client.enroll(page, group.resource, group.password);
    const call = (tool = search, args: unknown = { query: "in:general" }) =>
      updateRpc(group.resource, tokens.access_token, "patchbay.call", {
        connectionId: saved.id,
        toolId: tool.id,
        definitionFingerprint: tool.fingerprint,
        arguments: args,
      });
    const denied = await call();
    expect(denied.error ?? denied.result?.isError).toBeTruthy();
    expect(h.upstream.calls).toHaveLength(1);
    async function mode(value: string) {
      const current = await h.request(`access-groups/${group.id}`);
      const result = await h.request(
        `access-groups/${group.id}/grants/${saved.id}`,
        { revision: current.body.revision, mode: value },
        "PUT",
      );
      expect(result.status).toBe(200);
    }
    await mode("all");
    const called = await call();
    expect(called.result?.isError).not.toBe(true);
    expect(JSON.stringify(called)).toContain("Controlled Slack response");
    expect(JSON.stringify(called)).not.toContain(h.upstream.session.xoxc);
    expect(JSON.stringify(called)).not.toContain(
      encodeURIComponent(h.upstream.session.xoxc),
    );
    expect(JSON.stringify(called)).not.toContain(
      encodeURIComponent(h.upstream.session.xoxd),
    );
    expect(h.upstream.calls.at(-1)).toMatchObject({
      method: "search.messages",
      cookie: "d=xoxd-session%2Bcookie%2Fcanary%3D",
    });
    const invoked = () =>
      h.upstream.calls.filter((entry) => entry.method !== "auth.test").length;
    const before = invoked();
    const arbitrary = await call(search, {
      query: "test",
      method: "admin.users.remove",
      workspace: "foreign",
    });
    expect(arbitrary.error ?? arbitrary.result?.isError).toBeTruthy();
    expect(invoked()).toBe(before);
    await mode("selected");
    const blocked = await call();
    expect(blocked.error ?? blocked.result?.isError).toBeTruthy();
    expect(invoked()).toBe(before);
    await mode("all");
    for (const mode of ["rate-limit", "disconnect", "large", "deep"]) {
      h.upstream.controls.mode = mode;
      const count = invoked();
      const result = await call(send, {
        channel: "C12345678",
        text: "Controlled fixture only",
      });
      expect(result.error ?? result.result?.isError).toBeTruthy();
      expect(invoked()).toBe(count + 1);
      expect(JSON.stringify(result)).not.toContain("canary");
    }
    h.upstream.controls.mode = "expired";
    const expired = await call();
    expect(expired.error ?? expired.result?.isError).toBeTruthy();
    const count = h.upstream.calls.length;
    await call();
    expect(h.upstream.calls).toHaveLength(count);
    expect(
      (await h.request(`connections/${saved.id}`)).body.credential.status,
    ).toBe("reauth-required");
  } finally {
    await client.close();
    await h.close();
  }
});

test("CLI exposes metadata only and imports an exact profile through verified Owner management", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  try {
    const saved = await h.connect();
    await writeFile(
      h.profileFile,
      JSON.stringify({
        workspaces: {
          selected: {
            auth_type: "browser",
            workspace_id: "T12345678",
            workspace_name: "Local selected",
            workspace_url: "https://controlled.slack.com",
            user_id: "UFOREIGN",
            xoxc_token: "xoxc-cli-credential-canary",
            xoxd_token: "xoxd-cli-cookie-canary",
          },
          other: {
            auth_type: "browser",
            workspace_id: "TOTHER",
            workspace_name: "Other",
            workspace_url: "https://other.slack.com",
            user_id: "UOTHER",
            xoxc_token: "xoxc-other-credential-canary",
            xoxd_token: "xoxd-other-cookie-canary",
          },
        },
      }),
    );
    const listed = await installation
      .launch(["slack", "profiles", "--slackcli-file", h.profileFile, "--json"])
      .result();
    expect(listed.code).toBe(0);
    expect(JSON.parse(listed.stdout).profiles).toHaveLength(2);
    expect(listed.stdout + listed.stderr).not.toContain("canary");
    const missing = await installation
      .launch(["slack", "import", "--slackcli-file", h.profileFile, "--json"])
      .result();
    expect(missing.code).not.toBe(0);
    expect(missing.stderr).toContain("SLACK_PROFILE_REQUIRED");
    const credential = await issue(installation.url, h.cookie);
    const imported = await installation
      .launch(
        [
          "slack",
          "import",
          "--slackcli-file",
          h.profileFile,
          "--workspace",
          "selected",
          "--url",
          installation.url,
          "--allow-insecure-http",
          "--id",
          saved.id,
          "--revision",
          String(saved.revision),
          "--json",
        ],
        false,
        undefined,
        { PATCHBAY_MANAGEMENT_TOKEN: credential.token },
      )
      .result();
    expect(imported.code).not.toBe(0);
    expect(imported.stderr).toContain("SLACK_IDENTITY_MISMATCH");
    expect(imported.stdout + imported.stderr).not.toContain("canary");
    expect(h.upstream.calls).toHaveLength(1);
    expect((await h.request(`connections/${saved.id}`)).body.revision).toBe(
      saved.revision,
    );
  } finally {
    await h.close();
  }
});

test("Slack session backups restore behind independent Owner review and a bounded test", async ({
  installation,
}) => {
  test.setTimeout(90_000);
  const h = await slackHarness(installation);
  let restoredServer: ReturnType<typeof installation.launch> | undefined;
  try {
    const saved = await h.connect();
    await h.stop();
    const archive = join(installation.directory, "slack.pby");
    const passphrase = "Slack archive passphrase canary";
    const exported = await installation
      .launch(
        [
          "backup",
          "export",
          "--data-dir",
          installation.dataDir,
          "--output",
          archive,
          "--backup-secret-stdin",
          "--json",
        ],
        false,
        passphrase,
      )
      .result();
    expect(exported.code, exported.stderr).toBe(0);
    const replacement = "Restored Slack Owner password 123!";
    const passwordFile = join(installation.directory, "restored-password");
    await writeFile(passwordFile, replacement, { mode: 0o600 });
    const destination = join(installation.directory, "restored-slack");
    const restored = await installation
      .launch(
        [
          "backup",
          "restore",
          "--input",
          archive,
          "--data-dir",
          destination,
          "--origin",
          installation.url,
          "--backup-secret-stdin",
          "--password-file",
          passwordFile,
          "--yes",
          "--json",
        ],
        false,
        passphrase,
      )
      .result();
    expect(restored.code, restored.stderr).toBe(0);
    expect(restored.stdout + restored.stderr).not.toContain(
      h.upstream.session.xoxc,
    );
    const report = JSON.parse(restored.stdout);
    restoredServer = installation.launch([
      "serve",
      "--data-dir",
      destination,
      "--port",
      String(installation.port),
      "--origin",
      installation.url,
      "--dev-catalog",
    ]);
    await restoredServer.ready();
    const old = await h.request(`connections/${saved.id}`);
    expect(old.status).toBe(401);
    const login = await fetch(`${installation.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: browserHeaders(installation.url),
      body: JSON.stringify({ email: identifier, password: replacement }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const headers = browserHeaders(installation.url, cookie);
    const probe = () =>
      fetch(
        `${installation.url}/api/management/v1/connections/${saved.id}/probe`,
        { method: "POST", headers, body: "{}" },
      );
    expect((await probe()).status).toBe(409);
    expect(h.upstream.calls).toHaveLength(1);
    const repair = report.connections[0];
    const review = await fetch(
      `${installation.url}/api/management/v1/restore/connection`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          id: saved.id,
          revision: saved.revision,
          endpoint: repair.endpoint,
          network: repair.network,
          account: repair.account,
          resource: repair.resource,
          currentPassword: replacement,
          confirm: true,
        }),
      },
    );
    expect(review.status, await review.text()).toBe(200);
    const tested = await probe();
    expect(tested.status, await tested.text()).toBe(200);
    expect(h.upstream.calls.at(-1)?.method).toBe("auth.test");
  } finally {
    await restoredServer?.stop();
    await h.close();
  }
});
