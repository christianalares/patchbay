import { createHash, randomBytes, randomUUID } from "node:crypto";
import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "./installation.js";
import { browserHeaders, identifier, login, password } from "./management.js";
import { slackHarness } from "./slack-session.js";

test("a local Slack login transfers only the workspace selected by its approving Owner", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  const attemptId = randomUUID();
  const proof = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(proof).digest("base64url");
  const local = async (input: object, headers: Record<string, string> = {}) => {
    const response = await fetch(`${installation.url}/api/slack-login/client`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ attemptId, proof, ...input }),
    });
    return { status: response.status, body: await response.json() };
  };
  try {
    const approved = await h.request("slack-login/approve", {
      attemptId,
      challenge,
    });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect((await local({ action: "poll" })).body.state).toBe("signing-in");
    expect(
      (
        await local({
          action: "poll",
          proof: randomBytes(32).toString("base64url"),
        })
      ).status,
    ).toBe(403);
    expect(
      (await local({ action: "poll" }, { Origin: installation.url })).status,
    ).toBe(403);
    const sourceRevision = "a".repeat(64);
    const profile = {
      profile: "work",
      name: "Controlled Work",
      workspaceUrl: h.upstream.origin,
      teamId: h.upstream.session.teamId,
      userId: h.upstream.session.userId,
    };
    expect(
      (
        await local({
          action: "profiles",
          sourceRevision,
          profiles: [
            profile,
            { ...profile, profile: "other", userId: "UOTHER" },
          ],
        })
      ).status,
    ).toBe(200);
    expect(h.upstream.calls).toHaveLength(0);
    expect(
      (await local({ action: "complete", session: h.upstream.session })).status,
    ).toBe(409);
    const selected = await h.request("slack-login/select", {
      attemptId,
      profile: "work",
      sourceRevision,
      name: "Local Slack Work",
    });
    expect(selected.status, JSON.stringify(selected.body)).toBe(200);
    expect((await local({ action: "poll" })).body.selection.profile).toBe(
      "work",
    );
    const saved = await local({
      action: "complete",
      session: h.upstream.session,
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.state).toBe("connected");
    expect(
      (await local({ action: "complete", session: h.upstream.session })).status,
    ).toBe(409);
    const connections = await h.request("connections");
    expect(connections.body).toHaveLength(1);
    expect(connections.body[0]).toMatchObject({
      name: "Local Slack Work",
      sourceIdentity: "slack:T12345678/U12345678",
    });
    expect(h.upstream.calls.map((call) => call.method)).toEqual(["auth.test"]);
    expect(
      JSON.stringify([
        approved.body,
        selected.body,
        saved.body,
        connections.body,
      ]),
    ).not.toContain("canary");
    expect(
      (await h.request(`slack-login/${attemptId}`)).body.connectionId,
    ).toBe(connections.body[0].id);
  } finally {
    await h.close();
  }
});

test("the local connector waits for browser approval and completes selected Slack sign-in", async ({
  installation,
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const h = await slackHarness(installation);
  const marker = join(installation.directory, "helper-started");
  const executable = join(installation.directory, "controlled-slackcli");
  await writeFile(executable, `#!/bin/sh\n/usr/bin/touch '${marker}'\n`, {
    mode: 0o700,
  });
  const connector = installation.launch([
    "slack",
    "connect",
    "--url",
    installation.url,
    "--no-browser",
    "--executable",
    executable,
    "--slackcli-file",
    h.profileFile,
    "--json",
  ]);
  try {
    await expect
      .poll(() => connector.output().stdout)
      .toContain("authorizationUrl");
    const authorization = JSON.parse(
      connector.output().stdout.trim().split("\n")[0] ?? "{}",
    );
    await expect(access(marker)).rejects.toThrow();
    await page.goto(authorization.authorizationUrl);
    await expect(
      page.getByRole("heading", { name: "Owner sign in" }),
    ).toBeVisible();
    await page.getByLabel("Email", { exact: true }).fill(identifier);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("button", { name: "Continue to Slack", exact: true })
      .click();
    await expect(
      page.getByLabel("Slack workspace and user", { exact: true }),
    ).toBeVisible();
    await access(marker);
    await page.getByLabel("Slack workspace and user", { exact: true }).click();
    await page.getByRole("option", { name: /Controlled Work/ }).click();
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("From this Mac");
    await page.screenshot({
      path: testInfo.outputPath("slack-local-login.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Connect selected workspace", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Refresh tools", exact: true }),
    ).toBeVisible();
    const result = await connector.result();
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout + result.stderr).not.toContain("canary");
    expect(
      JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "{}").connected,
    ).toBe(true);
    expect((await h.request("connections")).body).toHaveLength(1);
  } finally {
    await connector.stop();
    await h.close();
  }
});

async function localAttempt(
  h: Awaited<ReturnType<typeof slackHarness>>,
  origin: string,
) {
  const attemptId = randomUUID();
  const proof = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(proof).digest("base64url");
  const approved = await h.request("slack-login/approve", {
    attemptId,
    challenge,
  });
  expect(approved.status, JSON.stringify(approved.body)).toBe(200);
  return {
    attemptId,
    async client(input: object) {
      const response = await fetch(`${origin}/api/slack-login/client`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId, proof, ...input }),
      });
      return { status: response.status, body: await response.json() };
    },
  };
}

test("Owner Slack handoff reports shortcut name conflicts at selection and completion", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  try {
    const existing = await h.connect("Slack.Work");
    const attempt = await localAttempt(h, installation.url);
    const sourceRevision = "c".repeat(64);
    const profile = {
      profile: "work",
      name: "Controlled Work",
      workspaceUrl: h.upstream.origin,
      teamId: h.upstream.session.teamId,
      userId: h.upstream.session.userId,
    };
    const profiles = await attempt.client({
      action: "profiles",
      sourceRevision,
      profiles: [profile],
    });
    expect(profiles.status).toBe(200);
    const select = (name: string) => {
      return h.request("slack-login/select", {
        attemptId: attempt.attemptId,
        profile: profile.profile,
        sourceRevision,
        name,
      });
    };
    const occupied = await select("SLACK--Work");
    expect(occupied.status).toBe(409);
    expect(occupied.body.error.code).toBe("CONNECTION_SHORTCUT_NAME_CONFLICT");
    const pending = await attempt.client({ action: "poll" });
    expect(pending.body.state).toBe("select-workspace");

    const selected = await select("Slack Personal");
    expect(selected.status).toBe(200);
    await h.connect("Slack.Personal");
    const completed = await attempt.client({
      action: "complete",
      session: h.upstream.session,
    });
    expect(completed.status).toBe(409);
    expect(completed.body.error.code).toBe("CONNECTION_SHORTCUT_NAME_CONFLICT");
    const connections = await h.request("connections");
    expect(connections.body).toHaveLength(2);
    expect(connections.body).toContainEqual(existing);
    expect(h.upstream.calls).toHaveLength(2);
  } finally {
    await h.close();
  }
});

test("a Slack handoff expiring during identity verification cannot save credentials", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  try {
    const attempt = await localAttempt(h, installation.url);
    const sourceRevision = "b".repeat(64);
    expect(
      (
        await attempt.client({
          action: "profiles",
          sourceRevision,
          profiles: [
            {
              profile: "work",
              name: "Held Slack",
              workspaceUrl: h.upstream.origin,
              teamId: h.upstream.session.teamId,
              userId: h.upstream.session.userId,
            },
          ],
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await h.request("slack-login/select", {
          attemptId: attempt.attemptId,
          profile: "work",
          sourceRevision,
          name: "Expired Slack",
        })
      ).status,
    ).toBe(200);
    h.upstream.controls.mode = "hold-auth";
    const saving = attempt.client({
      action: "complete",
      session: h.upstream.session,
    });
    await expect.poll(() => h.upstream.calls.length).toBe(1);
    await installation.advanceClock(600_001);
    h.upstream.controls.releaseAuth();
    expect((await saving).status).toBe(409);
    expect((await h.request("connections")).body).toHaveLength(0);
  } finally {
    h.upstream.controls.releaseAuth();
    await h.close();
  }
});

test("Slack sign-in limits pending attempts and releases capacity after cancellation", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  const ids = Array.from({ length: 9 }, () => randomUUID());
  try {
    for (const attemptId of ids.slice(0, 8)) {
      expect(
        (
          await h.request("slack-login/approve", {
            attemptId,
            challenge: "a".repeat(43),
          })
        ).status,
      ).toBe(200);
    }
    expect(
      (
        await h.request("slack-login/approve", {
          attemptId: ids[8],
          challenge: "a".repeat(43),
        })
      ).status,
    ).toBe(429);
    expect(
      (await h.request("slack-login/cancel", { attemptId: ids[0] })).status,
    ).toBe(200);
    expect(
      (
        await h.request("slack-login/approve", {
          attemptId: ids[8],
          challenge: "a".repeat(43),
        })
      ).status,
    ).toBe(200);
    expect(h.upstream.calls).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("a Slack handoff stays bound to its Owner browser and stops on logout", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  try {
    const unauthenticated = await fetch(
      `${installation.url}/api/management/v1/slack-login/approve`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: installation.url,
          "X-Patchbay-Request": "1",
        },
        body: "{}",
      },
    );
    expect(unauthenticated.status).toBe(401);
    const attempt = await localAttempt(h, installation.url);
    const other = await login(installation.url);
    const foreign = await fetch(
      `${installation.url}/api/management/v1/slack-login/${attempt.attemptId}`,
      { headers: browserHeaders(installation.url, other) },
    );
    expect(foreign.status).toBe(409);
    const loggedOut = await fetch(`${installation.url}/api/auth/sign-out`, {
      method: "POST",
      headers: h.headers,
      body: "{}",
    });
    expect(loggedOut.status).toBe(200);
    expect((await attempt.client({ action: "poll" })).status).toBe(409);
    expect(h.upstream.calls).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("expired and restarted Slack handoffs cannot import a session", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  try {
    const expired = await localAttempt(h, installation.url);
    await installation.advanceClock(600_001);
    expect(
      (
        await expired.client({
          action: "complete",
          session: h.upstream.session,
        })
      ).status,
    ).toBe(409);
    const pending = await localAttempt(h, installation.url);
    await h.restart();
    expect(
      (
        await pending.client({
          action: "complete",
          session: h.upstream.session,
        })
      ).status,
    ).toBe(409);
    expect((await pending.client({ action: "poll" })).body.state).toBe(
      "pending",
    );
    expect((await h.request("connections")).body).toHaveLength(0);
    expect(h.upstream.calls).toHaveLength(0);
  } finally {
    await h.close();
  }
});

test("the connector refuses a local session store changed after workspace selection", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  const executable = join(installation.directory, "controlled-slackcli");
  await writeFile(executable, "#!/bin/sh\nexit 0\n", { mode: 0o700 });
  const connector = installation.launch([
    "slack",
    "connect",
    "--url",
    installation.url,
    "--no-browser",
    "--executable",
    executable,
    "--slackcli-file",
    h.profileFile,
  ]);
  try {
    await expect
      .poll(() => connector.output().stdout)
      .toContain("authorizationUrl");
    const url = new URL(
      JSON.parse(connector.output().stdout.trim()).authorizationUrl,
    );
    const input = Object.fromEntries(url.searchParams);
    expect((await h.request("slack-login/approve", input)).status).toBe(200);
    await expect
      .poll(
        async () =>
          (await h.request(`slack-login/${input.attemptId}`)).body.state,
      )
      .toBe("select-workspace");
    const status = (await h.request(`slack-login/${input.attemptId}`)).body;
    await h.writeProfiles(" changed");
    expect(
      (
        await h.request("slack-login/select", {
          attemptId: input.attemptId,
          profile: "work",
          sourceRevision: status.sourceRevision,
          name: "Changed Slack",
        })
      ).status,
    ).toBe(200);
    const result = await connector.result();
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("SLACK_SELECTION_CHANGED");
    expect(h.upstream.calls).toHaveLength(0);
    expect((await h.request("connections")).body).toHaveLength(0);
  } finally {
    await connector.stop();
    await h.close();
  }
});

test("cancelling Slack setup stops a waiting local login process", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  const executable = join(installation.directory, "waiting-slackcli");
  const marker = join(installation.directory, "waiting-helper-started");
  await writeFile(
    executable,
    `#!/bin/sh\n/usr/bin/touch '${marker}'\nexec /bin/sleep 60\n`,
    { mode: 0o700 },
  );
  const connector = installation.launch([
    "slack",
    "connect",
    "--url",
    installation.url,
    "--no-browser",
    "--executable",
    executable,
    "--slackcli-file",
    h.profileFile,
  ]);
  try {
    await expect
      .poll(() => connector.output().stdout)
      .toContain("authorizationUrl");
    const url = new URL(
      JSON.parse(connector.output().stdout.trim()).authorizationUrl,
    );
    const input = Object.fromEntries(url.searchParams);
    expect((await h.request("slack-login/approve", input)).status).toBe(200);
    await expect
      .poll(async () => {
        try {
          await access(marker);
          return true;
        } catch {
          return false;
        }
      })
      .toBe(true);
    expect(
      (await h.request("slack-login/cancel", { attemptId: input.attemptId }))
        .status,
    ).toBe(200);
    const result = await connector.result();
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("SLACK_LOGIN_FAILED");
    expect((await h.request("connections")).body).toHaveLength(0);
    expect(h.upstream.calls).toHaveLength(0);
  } finally {
    await connector.stop();
    await h.close();
  }
});
