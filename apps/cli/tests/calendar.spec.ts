import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";

test("released Calendar recipe creates an OAuth Connection with exact bounded tools and safe setup guidance", async ({
  installation,
}, testInfo) => {
  const app = await consumerInstallation(installation);
  try {
    async function request(path: string, input?: unknown) {
      const response = await fetch(
        `${installation.url}/api/management/v1/${path}`,
        {
          method: input === undefined ? "GET" : "POST",
          headers: app.headers,
          ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        },
      );
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(200);
      return body;
    }
    const catalog = await request("catalog");
    const provider = catalog.providers.find(
      (entry: { origin: string; providerId: string }) => {
        return entry.origin === "bundled" && entry.providerId === "calendar";
      },
    );
    expect(provider?.status).toBe("compatible");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(
      testInfo.outputPath("calendar-public-receipt.json"),
      `${JSON.stringify({ origin: provider.origin, providerId: provider.providerId, revision: provider.revision, digest: provider.digest, provenance: provider.provenance }, null, 2)}\n`,
    );
    const input = {
      origin: "bundled",
      providerId: "calendar",
      revision: provider.revision,
      digest: provider.digest,
      setupId: "rest",
      name: "Calendar Work",
      account: "private-account-note-canary",
      resource: "private-resource-note-canary",
      network: "public",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
    };
    const preview = await request("catalog/create/preview", input);
    expect(preview.resolved.oauth).toMatchObject({
      issuer: "https://accounts.google.com",
      metadataEndpoint: {
        url: "https://accounts.google.com/.well-known/openid-configuration",
        network: "public",
        allowLoopbackHttp: false,
      },
      authorizationEndpoint: {
        url: "https://accounts.google.com/o/oauth2/v2/auth",
      },
      tokenEndpoint: { url: "https://oauth2.googleapis.com/token" },
      clientAuthMethod: "client_secret_post",
      scopes: [
        "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
        "https://www.googleapis.com/auth/calendar.events.readonly",
      ],
      authorizationParameters: {
        access_type: "offline",
        prompt: "consent select_account",
        include_granted_scopes: "false",
      },
    });
    const created = await request("catalog/create", {
      ...input,
      confirmation: preview.confirmation,
    });
    expect(created.credential).toMatchObject({
      type: "oauth",
      configured: false,
    });
    const fork = await request("catalog/local/fork", {
      origin: "bundled",
      providerId: "calendar",
      revision: provider.revision,
      digest: provider.digest,
    });
    const authored = JSON.parse(fork.definitionJson);
    expect(
      Object.keys(authored.setups[0].target.document.paths).sort(),
    ).toEqual([
      "/calendars/{calendarId}/events",
      "/calendars/{calendarId}/events/{eventId}",
      "/users/me/calendarList",
    ]);
    const guide = await request(`connections/${created.id}/oauth/guidance`);
    expect(guide.saved.provenance).toEqual({
      origin: "bundled",
      providerId: "calendar",
      revision: 1,
      digest: provider.digest,
    });
    expect(guide.saved.callback).toMatch(
      /\/api\/upstream\/oauth\/callback\/[a-f0-9]{64}$/,
    );
    expect(guide.saved.prompt).toContain("H3 #38");
    expect(guide.saved.prompt).toContain("seven days");
    expect(guide.saved.prompt).not.toContain(input.account);
    expect(guide.saved.prompt).not.toContain(input.resource);
  } finally {
    await app.server.stop();
  }
});

test("Calendar alone routes two accounts once and preserves explicit pages, all-day, timed, recurring and cancelled event JSON", async ({
  installation,
  page,
}) => {
  const { calendarHarness, calendarScopes } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    const work = await h.create();
    const personal = await h.create("Calendar Private");
    const a = await h.authorize(work.id, "work");
    const b = await h.authorize(personal.id, "private");
    expect(a.attempt.attemptId).not.toBe(b.attempt.attemptId);
    expect(a.attempt.headers.Cookie).not.toBe(b.attempt.headers.Cookie);
    for (const grant of [a, b]) {
      const auth = new URL(grant.attempt.authorizationUrl);
      expect(Object.fromEntries(auth.searchParams)).toMatchObject({
        client_id: "shared-client",
        scope: calendarScopes.join(" "),
        response_type: "code",
        code_challenge_method: "S256",
        redirect_uri:
          grant.attempt.callback.origin + grant.attempt.callback.pathname,
        access_type: "offline",
        prompt: "consent select_account",
        include_granted_scopes: "false",
      });
      expect(auth.searchParams.has("resource")).toBe(false);
      expect(auth.searchParams.has("login_hint")).toBe(false);
      expect(grant.preview.accountVerified).toBe(false);
      expect(grant.preview.refreshTokenAvailable).toBe(true);
    }
    const exchanges = h.upstream.oauth.traffic.filter(
      (entry) => entry.path === "/token",
    );
    expect(exchanges).toHaveLength(2);
    for (const exchange of exchanges) {
      expect(exchange.body.get("client_secret")).toBe(
        "calendar-app-secret-canary",
      );
      expect(exchange.body.get("resource")).toBeNull();
      expect(exchange.cookie).toBe("");
    }
    expect(h.upstream.calls).toHaveLength(0);
    const connections = await h.request("connections");
    expect(
      connections.body.map((entry: { id: string }) => entry.id).sort(),
    ).toEqual([work.id, personal.id].sort());
    c = await h.consumer(page, [work.id, personal.id]);
    const inventory = await c.items();
    expect(inventory).toHaveLength(6);
    const calendars = await c.item(work.id, "/users/me/calendarList");
    const privateCalendars = await c.item(
      personal.id,
      "/users/me/calendarList",
    );
    const listed = await c.call(calendars, {});
    expect(listed.result.structuredContent.items).toEqual([
      { id: "work@example.test", accessRole: "reader" },
    ]);
    const privateListed = await c.call(privateCalendars, {});
    expect(privateListed.result.structuredContent.items[0].id).toBe(
      "private@example.test",
    );
    const empty = await c.call(calendars, {
      query: {
        pageToken: listed.result.structuredContent.nextPageToken,
        maxResults: 100,
      },
    });
    expect(empty.result.structuredContent).toEqual({});
    const events = await c.item(work.id, "/calendars/{calendarId}/events");
    const first = await c.call(events, { path: { calendarId: "primary" } });
    expect(first.result.structuredContent.items).toEqual([
      {
        id: "work-all-day",
        summary: "calendar-summary-content-canary",
        start: { date: "2026-10-25" },
        end: { date: "2026-10-26" },
        recurrence: ["RRULE:FREQ=YEARLY"],
      },
      {
        id: "work-timed",
        start: {
          dateTime: "2026-10-25T01:30:00+02:00",
          timeZone: "Europe/Stockholm",
        },
        end: {
          dateTime: "2026-10-25T02:30:00+01:00",
          timeZone: "Europe/Stockholm",
        },
      },
      { id: "work-cancelled", status: "cancelled" },
    ]);
    const next = await c.call(events, {
      path: { calendarId: "team +@example.test" },
      query: {
        pageToken: first.result.structuredContent.nextPageToken,
        maxResults: 1,
        q: "planning + &",
        timeMin: "2026-10-24T00:00:00+02:00",
        timeMax: "2026-10-26T00:00:00+01:00",
        singleEvents: true,
      },
    });
    expect(next.result.structuredContent).toEqual({});
    const event = await c.item(
      work.id,
      "/calendars/{calendarId}/events/{eventId}",
    );
    const result = await c.call(event, {
      path: { calendarId: "team +@example.test", eventId: "event +" },
    });
    expect(result.result.structuredContent).toEqual({
      id: "event +",
      status: "cancelled",
      recurringEventId: "work-recurring",
      originalStartTime: { date: "2026-10-25" },
      description: "calendar-description-content-canary",
      future: { preserve: [null, true, { nested: "JSON" }] },
      htmlLink: `${h.upstream.oauth.origin}/never-follow-event-link`,
    });
    expect(h.upstream.calls.map((call) => call.url)).toEqual([
      "/calendar/v3/users/me/calendarList",
      "/calendar/v3/users/me/calendarList",
      "/calendar/v3/users/me/calendarList?pageToken=next%20%2B%20page&maxResults=100",
      "/calendar/v3/calendars/primary/events",
      "/calendar/v3/calendars/team%20%2B%40example.test/events?pageToken=events%20%2B%20next&maxResults=1&q=planning%20%2B%20%26&timeMin=2026-10-24T00%3A00%3A00%2B02%3A00&timeMax=2026-10-26T00%3A00%3A00%2B01%3A00&singleEvents=true",
      "/calendar/v3/calendars/team%20%2B%40example.test/events/event%20%2B",
    ]);
    expect(
      h.upstream.calls.every(
        (call) =>
          call.method === "GET" && call.body === "" && !call.headers.cookie,
      ),
    ).toBe(true);
    expect(h.upstream.calls[0]?.headers.authorization).not.toBe(
      h.upstream.calls[1]?.headers.authorization,
    );
    await h.restart();
    const restartedWork = await c.call(calendars, {});
    const restartedPrivate = await c.call(privateCalendars, {});
    expect(restartedWork.result.structuredContent.items[0].id).toBe(
      "work@example.test",
    );
    expect(restartedPrivate.result.structuredContent.items[0].id).toBe(
      "private@example.test",
    );
    expect(
      h.upstream.oauth.traffic.filter((entry) => entry.path === "/token"),
    ).toHaveLength(2);
    const activity = await h.request("activity");
    const guidance = await h.request(`connections/${work.id}/oauth/guidance`);
    const diagnostics = JSON.stringify([
      activity.body,
      guidance.body,
      h.output(),
    ]);
    for (const canary of [
      "secret-canary",
      "calendar-summary-content-canary",
      "calendar-description-content-canary",
    ]) {
      expect(diagnostics).not.toContain(canary);
    }
  } finally {
    await c?.client.close();
    await h.close();
  }
});
test("Calendar rejects undeclared inputs and route escapes before dispatch and enforces current group and tool grants", async ({
  installation,
  page,
}) => {
  const { calendarHarness } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    const work = await h.create();
    await h.authorize(work.id);
    const personal = await h.create("Calendar Private");
    await h.authorize(personal.id, "private");
    c = await h.consumer(page, [work.id]);
    const inventory = await c.items();
    expect(inventory.every((tool) => tool.connectionId === work.id)).toBe(true);
    const calendars = await c.item(work.id, "/users/me/calendarList");
    const events = await c.item(work.id, "/calendars/{calendarId}/events");
    const event = await c.item(
      work.id,
      "/calendars/{calendarId}/events/{eventId}",
    );
    for (const args of [
      { path: { userId: "other" } },
      { body: {} },
      { headers: { Authorization: "override" } },
      { query: { maxResults: 0 } },
      { query: { maxResults: 101 } },
      { query: { pageToken: null } },
      { query: { syncToken: "old" } },
      { query: { showHidden: true } },
      { account: "private" },
    ]) {
      const invalid = await c.call(calendars, args);
      expect(invalid.error?.data.code).toBe("INPUT_INVALID");
    }
    for (const args of [
      {},
      { path: {} },
      { path: { calendarId: "" } },
      { path: { calendarId: 7 } },
      { path: { calendarId: "../escape" } },
      { path: { calendarId: "a/b" } },
      { path: { calendarId: "%2fescape" } },
      { path: { calendarId: "a\\b" } },
      { path: { calendarId: "primary", account: "private" } },
      { path: { calendarId: "primary" }, query: { singleEvents: false } },
      { path: { calendarId: "primary" }, query: { singleEvents: "true" } },
      { path: { calendarId: "primary" }, query: { orderBy: "startTime" } },
      { path: { calendarId: "primary" }, query: { syncToken: "old" } },
      { path: { calendarId: "primary" }, query: { maxResults: 101 } },
      { path: { calendarId: "primary" }, query: { maxResults: 0 } },
      { path: { calendarId: "primary" }, query: { q: null } },
      { path: { calendarId: "primary" }, body: {} },
      { path: { calendarId: "primary" }, endpoint: "https://foreign.example" },
    ]) {
      const invalid = await c.call(events, args);
      expect(invalid.error?.data.code).toBe("INPUT_INVALID");
    }
    for (const args of [
      { path: { calendarId: "primary" } },
      { path: { calendarId: "primary", eventId: "" } },
      { path: { calendarId: "primary", eventId: ".." } },
      { path: { calendarId: "primary", eventId: "%5cescape" } },
      { path: { calendarId: "primary", eventId: "a/b" } },
      { path: { calendarId: "primary", eventId: "x" }, query: {} },
      { path: { calendarId: "primary", eventId: "x" }, body: {} },
    ]) {
      const invalid = await c.call(event, args);
      expect(invalid.error?.data.code).toBe("INPUT_INVALID");
    }
    const guessed = await c.rpc("patchbay.call", {
      connectionId: personal.id,
      toolId: calendars.toolId,
      definitionFingerprint: calendars.definitionFingerprint,
      arguments: {},
    });
    expect(guessed.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.calls).toHaveLength(0);
    await h.grant(c.group, work.id, "read-only");
    const unclassified = await c.call(calendars, {});
    expect(unclassified.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const policy = await h.request(
      `access-groups/${c.group.id}/grants/${work.id}/tools`,
    );
    const tool = policy.body.tools.find(
      (entry: { id: string }) => entry.id === calendars.toolId,
    );
    expect(tool.classification.value).toBe("unknown");
    const classified = await h.request(
      `connections/${work.id}/tools/${calendars.toolId}/classification`,
      {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        classificationRevision: tool.classificationRevision,
        classification: "read-only",
      },
      "PUT",
    );
    expect(classified.status).toBe(200);
    const permitted = await c.call(calendars, {});
    expect(permitted.result.structuredContent.items[0].id).toBe(
      "work@example.test",
    );
    const excluded = await c.call(events, { path: { calendarId: "primary" } });
    expect(excluded.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const current = await h.request(`access-groups/${c.group.id}`);
    const removed = await h.request(
      `access-groups/${c.group.id}/grants/${work.id}`,
      { revision: current.body.revision },
      "DELETE",
    );
    expect(removed.status).toBe(200);
    const revoked = await c.call(calendars, {});
    expect(revoked.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const remaining = await c.items();
    expect(remaining).toHaveLength(0);
    expect(h.upstream.calls).toHaveLength(1);
  } finally {
    await c?.client.close();
    await h.close();
  }
});
test("Calendar callback enforces issuer, state, cookie and S256 binding before the single code exchange", async ({
  installation,
}) => {
  const { calendarHarness } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  try {
    const work = await h.create();
    const personal = await h.create("Calendar Private");
    const a = await h.start(work.id);
    const b = await h.start(personal.id, "private");
    const count = () => {
      return h.upstream.oauth.traffic.filter((entry) => entry.path === "/token")
        .length;
    };
    const landing = await fetch(a.callback);
    expect(landing.status).toBe(200);
    expect(landing.headers.get("referrer-policy")).toBe("no-referrer");
    for (const transform of [
      (url: URL) => url.searchParams.delete("iss"),
      (url: URL) => url.searchParams.set("iss", "https://foreign.example"),
      (url: URL) => {
        return url.searchParams.set(
          "state",
          b.callback.searchParams.get("state") ?? "",
        );
      },
      (url: URL) => url.searchParams.append("code", "duplicate"),
    ]) {
      const url = new URL(a.callback);
      transform(url);
      const result = await h.complete(a, url.search);
      expect(result.status).not.toBe(200);
    }
    const swappedCookie = await h.complete({ ...a, headers: b.headers });
    expect(swappedCookie.status).not.toBe(200);
    expect(count()).toBe(0);
    const good = await h.complete(a);
    expect(good.status, JSON.stringify(good.body)).toBe(200);
    const replayed = await h.complete(a);
    expect(replayed.status).not.toBe(200);
    expect(count()).toBe(1);
    const otherCompleted = await h.complete(b);
    expect(otherCompleted.status).toBe(200);
    expect(count()).toBe(2);
    expect(h.upstream.calls).toHaveLength(0);
    expect(JSON.stringify([good.body, h.output()])).not.toContain(
      "secret-canary",
    );
  } finally {
    await h.close();
  }
});

test("Calendar concurrent expiry rotates one grant durably and an omitted replacement stays within that same grant", async ({
  installation,
  page,
}) => {
  const { calendarHarness } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    h.upstream.oauth.controls.expiresIn = 120;
    const work = await h.create();
    await h.authorize(work.id);
    const personal = await h.create("Calendar Private");
    h.upstream.oauth.controls.expiresIn = 3600;
    await h.authorize(personal.id, "private");
    c = await h.consumer(page, [work.id, personal.id]);
    const calendarListTool = await c.item(work.id, "/users/me/calendarList");
    const privateCalendarListTool = await c.item(
      personal.id,
      "/users/me/calendarList",
    );
    await installation.advanceClock(70_000);
    h.upstream.oauth.controls.expiresIn = 120;
    h.upstream.oauth.controls.holdToken = true;
    const first = c.call(calendarListTool, {});
    const second = c.call(calendarListTool, {});
    await expect
      .poll(() => {
        return h.upstream.oauth.traffic.filter(
          (entry) => entry.body.get("grant_type") === "refresh_token",
        ).length;
      })
      .toBe(1);
    expect(h.upstream.calls).toHaveLength(0);
    h.upstream.oauth.controls.holdToken = false;
    h.upstream.oauth.release();
    const results = await Promise.all([first, second]);
    expect(
      results.map((entry) => entry.result.structuredContent.items[0].id),
    ).toEqual(["work@example.test", "work@example.test"]);
    const before = h.upstream.calls[0]?.headers.authorization;
    await h.restart();
    const restarted = await c.call(calendarListTool, {});
    expect(restarted.result.structuredContent.items[0].id).toBe(
      "work@example.test",
    );
    expect(h.upstream.calls[2]?.headers.authorization).toBe(before);
    h.upstream.oauth.controls.omitRefresh = true;
    await installation.advanceClock(70_000);
    const omittedReplacement = await c.call(calendarListTool, {});
    expect(omittedReplacement.result.structuredContent.items[0].id).toBe(
      "work@example.test",
    );
    await h.restart();
    await installation.advanceClock(70_000);
    const retainedReplacement = await c.call(calendarListTool, {});
    expect(retainedReplacement.result.structuredContent.items[0].id).toBe(
      "work@example.test",
    );
    const rotations = h.upstream.oauth.traffic.filter(
      (entry) => entry.body.get("grant_type") === "refresh_token",
    );
    expect(rotations).toHaveLength(3);
    expect(rotations[0]?.body.get("refresh_token")).not.toBe(
      rotations[1]?.body.get("refresh_token"),
    );
    expect(rotations[1]?.body.get("refresh_token")).toBe(
      rotations[2]?.body.get("refresh_token"),
    );
    const privateResult = await c.call(privateCalendarListTool, {});
    expect(privateResult.result.structuredContent.items[0].id).toBe(
      "private@example.test",
    );
    expect(h.upstream.calls.at(-1)?.account).toBe("private");
    expect(JSON.stringify(h.output())).not.toContain("secret-canary");
  } finally {
    h.upstream.oauth.release();
    await c?.client.close();
    await h.close();
  }
});
test("Calendar missing required scopes cannot apply and broader or unreported scopes never add tools or verified identity", async ({
  installation,
  page,
}) => {
  const { calendarHarness, calendarScopes } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    const work = await h.create();
    h.upstream.oauth.controls.scope = calendarScopes[0] ?? "";
    const partial = await h.start(work.id);
    const staged = await h.complete(partial);
    expect(staged.status).toBe(200);
    expect(staged.body.requiredScopesMissing).toBe(true);
    const denied = await h.request(
      `connections/${work.id}/oauth/confirm`,
      {
        revision: partial.revision,
        attemptId: partial.attemptId,
        confirmUnverifiedAccount: true,
      },
      "POST",
      partial.headers,
    );
    expect(denied.status).not.toBe(200);
    const unconfigured = await h.request(`connections/${work.id}`);
    expect(unconfigured.body.credential.configured).toBe(false);
    expect(h.upstream.calls).toHaveLength(0);
    h.upstream.oauth.controls.scope = `${calendarScopes.join(" ")} https://www.googleapis.com/auth/calendar`;
    const broad = await h.authorize(work.id);
    expect(broad.preview.scopes).toEqual([
      ...calendarScopes,
      "https://www.googleapis.com/auth/calendar",
    ]);
    expect(broad.preview.accountVerified).toBe(false);
    c = await h.consumer(page, [work.id]);
    const inventory = await c.items();
    expect(inventory).toHaveLength(3);
    const calendars = await c.item(work.id, "/users/me/calendarList");
    const permitted = await c.call(calendars, {});
    expect(permitted.result.structuredContent.items[0].id).toBe(
      "work@example.test",
    );
    const unknown = await h.create("Calendar Unreported");
    h.upstream.oauth.controls.omitScope = true;
    h.upstream.oauth.controls.omitExpiry = true;
    const unreported = await h.authorize(unknown.id, "unknown");
    expect(unreported.preview.scopes).toBeNull();
    expect(unreported.preview.expiresAt).toBeNull();
    expect(unreported.preview.accountVerified).toBe(false);
    const remaining = await c.items();
    expect(remaining.every((tool) => tool.connectionId === work.id)).toBe(true);
    expect(h.upstream.calls).toHaveLength(1);
  } finally {
    await c?.client.close();
    await h.close();
  }
});
test("fresh Calendar grant without refresh material reports its access-only limit and never borrows a sibling grant", async ({
  installation,
  page,
}) => {
  const { calendarHarness } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  let client: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    const sibling = await h.create("Calendar Private");
    await h.authorize(sibling.id, "private");
    h.upstream.oauth.controls.omitInitialRefresh = true;
    h.upstream.oauth.controls.expiresIn = 120;
    const work = await h.create();
    const grant = await h.authorize(work.id);
    expect(grant.preview.refreshTokenAvailable).toBe(false);
    const status = await h.request(`connections/${work.id}/oauth`);
    expect(status.body.grant).toMatchObject({ refreshTokenAvailable: false });
    await h.signInOwner(page);
    await page.goto(`${installation.url}/connections`);
    await page
      .getByRole("button", { name: "Inspect Calendar Work", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Manage upstream OAuth", exact: true })
      .click();
    await expect(
      page.getByRole("paragraph").filter({
        hasText:
          "Not returned; access-token lifetime only. Reconnect before unattended use.",
      }),
    ).toBeVisible();
    client = await h.consumer(page, [work.id, sibling.id]);
    const calendarListTool = await client.item(
      work.id,
      "/users/me/calendarList",
    );
    const first = await client.call(calendarListTool, {});
    expect(first.result.structuredContent.items[0].id).toBe(
      "work@example.test",
    );
    await installation.advanceClock(70_000);
    const expired = await client.call(calendarListTool, {});
    expect(expired.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect(h.upstream.calls).toHaveLength(1);
    expect(
      h.upstream.oauth.traffic.filter(
        (entry) => entry.body.get("grant_type") === "refresh_token",
      ),
    ).toHaveLength(0);
  } finally {
    await client?.client.close();
    await h.close();
  }
});
for (const failure of [401, 403, 429, "lost"] as const) {
  test(`Calendar ${failure} failure never replays a tool or borrows another Connection's token`, async ({
    installation,
    page,
  }) => {
    const { calendarHarness } = await import("./calendar.js");
    const h = await calendarHarness(installation);
    let c: Awaited<ReturnType<typeof h.consumer>> | undefined;
    try {
      const work = await h.create();
      await h.authorize(work.id);
      const personal = await h.create("Calendar Private");
      await h.authorize(personal.id, "private");
      c = await h.consumer(page, [work.id, personal.id]);
      const calendarListTool = await c.item(work.id, "/users/me/calendarList");
      const sibling = await c.item(personal.id, "/users/me/calendarList");
      if (failure === "lost") {
        h.upstream.controls.lost = true;
      } else {
        h.upstream.controls.status = failure;
      }
      const failed = await c.call(calendarListTool, {});
      expect(failed.error?.data.code).toBe(
        failure === 401 || failure === 403
          ? "CONNECTION_REAUTH_REQUIRED"
          : failure === 429
            ? "UPSTREAM_RATE_LIMITED"
            : "UPSTREAM_UNAVAILABLE",
      );
      expect(h.upstream.calls).toHaveLength(1);
      expect(
        h.upstream.oauth.traffic.filter((entry) => entry.path === "/token"),
      ).toHaveLength(2);
      h.upstream.controls.status = 200;
      h.upstream.controls.lost = false;
      if (failure === 401 || failure === 403) {
        const blocked = await c.call(calendarListTool, {});
        expect(blocked.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
        expect(h.upstream.calls).toHaveLength(1);
      }
      const privateResult = await c.call(sibling, {});
      expect(privateResult.result.structuredContent.items[0].id).toBe(
        "private@example.test",
      );
      expect(h.upstream.calls).toHaveLength(2);
      expect(h.upstream.calls[0]?.headers.authorization).not.toBe(
        h.upstream.calls[1]?.headers.authorization,
      );
      const history = await h.request("activity");
      for (const canary of ["secret-canary", "calendar-error-content-canary"]) {
        expect(
          JSON.stringify([failed, history.body, h.output()]),
        ).not.toContain(canary);
      }
    } finally {
      await c?.client.close();
      await h.close();
    }
  });
}
for (const tokenMode of ["invalid", "invalid_client", "lost"]) {
  test(`Calendar ${tokenMode} refresh requires fresh reconnect without replay or automatic consent`, async ({
    installation,
    page,
  }) => {
    const { calendarHarness } = await import("./calendar.js");
    const h = await calendarHarness(installation);
    let c: Awaited<ReturnType<typeof h.consumer>> | undefined;
    try {
      h.upstream.oauth.controls.expiresIn = 120;
      const work = await h.create();
      await h.authorize(work.id);
      h.upstream.oauth.controls.expiresIn = 3600;
      const personal = await h.create("Calendar Private");
      await h.authorize(personal.id, "private");
      c = await h.consumer(page, [work.id, personal.id]);
      const calendarListTool = await c.item(work.id, "/users/me/calendarList");
      const sibling = await c.item(personal.id, "/users/me/calendarList");
      await installation.advanceClock(70_000);
      h.upstream.oauth.controls.tokenMode = tokenMode;
      const result = await c.call(calendarListTool, {});
      expect(result.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
      expect(h.upstream.calls).toHaveLength(0);
      expect(
        h.upstream.oauth.traffic.filter(
          (entry) => entry.body.get("grant_type") === "refresh_token",
        ),
      ).toHaveLength(1);
      await h.restart();
      const afterRestart = await c.call(calendarListTool, {});
      expect(afterRestart.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
      expect(
        h.upstream.oauth.traffic.filter(
          (entry) => entry.body.get("grant_type") === "refresh_token",
        ),
      ).toHaveLength(1);
      expect(
        h.upstream.oauth.traffic.filter((entry) => entry.path === "/authorize"),
      ).toHaveLength(2);
      const privateResult = await c.call(sibling, {});
      expect(privateResult.result.structuredContent.items[0].id).toBe(
        "private@example.test",
      );
      expect(h.upstream.calls).toHaveLength(1);
      expect(JSON.stringify([result, h.output()])).not.toContain(
        "secret-canary",
      );
    } finally {
      await c?.client.close();
      await h.close();
    }
  });
}
test("Calendar same-app/account reuse keeps local grants separate while external revocation reveals provider coupling", async ({
  installation,
  page,
}) => {
  const { calendarHarness } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    const first = await h.create("Calendar One");
    await h.authorize(first.id, "same-account");
    const second = await h.create("Calendar Two");
    await h.authorize(second.id, "same-account");
    expect(first.id).not.toBe(second.id);
    c = await h.consumer(page, [first.id, second.id]);
    const one = await c.item(first.id, "/users/me/calendarList");
    const two = await c.item(second.id, "/users/me/calendarList");
    const firstIdentity = await c.call(one, {});
    expect(firstIdentity.result.structuredContent.items[0].id).toBe(
      "same-account@example.test",
    );
    const secondIdentity = await c.call(two, {});
    expect(secondIdentity.result.structuredContent.items[0].id).toBe(
      "same-account@example.test",
    );
    expect(h.upstream.calls[0]?.headers.authorization).not.toBe(
      h.upstream.calls[1]?.headers.authorization,
    );
    const current = await h.request(`connections/${first.id}`);
    const disconnect = await h.request(
      `connections/${first.id}/oauth/disconnect`,
      { revision: current.body.revision },
    );
    expect(disconnect.body.remoteRevocation).toBe("not-requested");
    const afterDisconnect = await c.call(two, {});
    expect(afterDisconnect.result.structuredContent.items[0].id).toBe(
      "same-account@example.test",
    );
    // An explicit external operator action models Google's project/account-wide grant revocation.
    h.upstream.oauth.revokeAccount("same-account");
    const afterRevocation = await c.call(two, {});
    expect(afterRevocation.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect(h.upstream.calls).toHaveLength(4);
    const guidance = await h.request(`connections/${second.id}/oauth/guidance`);
    expect(guidance.body.applied.prompt).toContain(
      "Separate client IDs in one project do not establish",
    );
    expect(guidance.body.applied.prompt).toContain("unknown external copies");
    expect(
      h.upstream.oauth.traffic.filter((entry) => entry.path === "/token"),
    ).toHaveLength(2);
  } finally {
    await c?.client.close();
    await h.close();
  }
});
test("Owner opens the selected Calendar app recipe before entering secrets and retains failed setup input", async ({
  installation,
  page,
}, testInfo) => {
  const { calendarHarness } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  try {
    await h.signInOwner(page);
    await page.goto(`${installation.url}/catalog`);
    await page
      .getByRole("article")
      .filter({ hasText: h.released.digest })
      .getByRole("button", { name: "Create Connection", exact: true })
      .click();
    await page
      .getByLabel("Connection name", { exact: true })
      .fill("Calendar Work");
    await page
      .getByLabel("Account decision", { exact: true })
      .fill("Unverified intended account");
    await page
      .getByLabel("Resource decision", { exact: true })
      .fill("Account-accessible calendars; no per-calendar consent");
    await page
      .getByRole("button", { name: "Review creation", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Confirm creation", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto(`${installation.url}/connections`);
    await page
      .getByRole("button", { name: "Inspect Calendar Work", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Manage upstream OAuth", exact: true })
      .click();
    const input = page.getByLabel("OAuth app setup JSON");
    const draftJson = await input.inputValue();
    const draft = JSON.parse(draftJson);
    expect(draft.issuer).toBe("https://accounts.google.com");
    expect(draft.metadataEndpoint.url).toBe(
      "https://accounts.google.com/.well-known/openid-configuration",
    );
    expect(draft.authorizationParameters).toEqual({
      access_type: "offline",
      prompt: "consent select_account",
      include_granted_scopes: "false",
    });
    expect(draft.clientSecret).toBeUndefined();
    expect(draft.scopes).toEqual([
      "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
      "https://www.googleapis.com/auth/calendar.events.readonly",
    ]);
    expect(draft.appId).toBe("calendar-web-app");
    await expect(
      page.getByRole("paragraph").filter({ hasText: h.released.digest }),
    ).toBeVisible();
    await expect(
      page.getByRole("paragraph").filter({
        hasText:
          /External Testing authorizations and refresh tokens expire seven days/,
      }),
    ).toBeVisible();
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"], {
        origin: installation.url,
      });
    await page
      .getByRole("button", { name: "Copy prompt to your agent", exact: true })
      .click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const promptValue = await page
      .getByLabel("Agent setup prompt", { exact: true })
      .inputValue();
    expect(copied).toBe(promptValue);
    expect(copied).toContain(h.released.digest);
    expect(copied).toContain("H3 #38");
    expect(copied).toContain("Gmail is not required");
    expect(copied).toContain("not per-calendar consent");
    expect(copied).toContain("Account labels remain unverified");
    expect(copied).not.toContain("secret-canary");
    const failed = JSON.stringify(
      { ...h.oauthSetup, clientSecret: "failed-calendar-app-secret-canary" },
      null,
      2,
    );
    h.upstream.oauth.controls.metadataMode = "issuer";
    await input.fill(failed);
    await page
      .getByRole("button", { name: "Save app setup", exact: true })
      .click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(input).toHaveValue(failed);
    expect(
      h.upstream.oauth.traffic.filter((entry) => entry.path === "/metadata"),
    ).toHaveLength(0);
    expect(h.upstream.calls).toHaveLength(0);
    await page.getByRole("dialog").evaluate((dialog) => {
      dialog.scrollTop = 0;
    });
    await page.screenshot({
      path: testInfo.outputPath("calendar-desktop-guidance.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("dialog").evaluate((dialog) => {
      dialog.scrollTop = 0;
    });
    const dialogFits = await page
      .getByRole("dialog")
      .evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth);
    expect(dialogFits).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("calendar-mobile-guidance.png"),
      animations: "disabled",
    });
    expect(JSON.stringify(h.output())).not.toContain(
      "failed-calendar-app-secret-canary",
    );
  } finally {
    await h.close();
  }
});
test("Calendar CLI creates from the bundled recipe and prints the same non-secret OAuth guide", async ({
  installation,
}) => {
  const { join } = await import("node:path");
  const { issue } = await import("./management.js");
  const app = await consumerInstallation(installation);
  const cliDir = join(installation.directory, "calendar-cli");
  try {
    const issued = await issue(installation.url, app.cookie, "Calendar CLI");
    const login = await installation
      .launch(
        [
          "auth",
          "login",
          "--url",
          installation.url,
          "--profile",
          "calendar",
          "--cli-dir",
          cliDir,
          "--token-stdin",
        ],
        false,
        issued.token,
      )
      .result();
    expect(login.code).toBe(0);
    async function command(args: string[], input?: unknown) {
      return installation
        .launch(
          [
            ...args,
            "--profile",
            "calendar",
            "--cli-dir",
            cliDir,
            ...(input === undefined ? [] : ["--input-stdin"]),
          ],
          false,
          input === undefined ? undefined : JSON.stringify(input),
        )
        .result();
    }
    const listed = await command(["catalog", "list", "--json"]);
    expect(listed.code).toBe(0);
    const provider = JSON.parse(listed.stdout).providers.find(
      (entry: { origin: string; providerId: string }) => {
        return entry.origin === "bundled" && entry.providerId === "calendar";
      },
    );
    const input = {
      origin: "bundled",
      providerId: "calendar",
      revision: provider.revision,
      digest: provider.digest,
      setupId: "rest",
      name: "CLI Calendar",
      account: "private-account-note-canary",
      resource: "private-resource-note-canary",
      network: "public",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
    };
    const preview = await command(
      ["catalog", "create-preview", "--json"],
      input,
    );
    expect(preview.code, preview.stderr).toBe(0);
    const created = await command(["catalog", "create", "--json"], {
      ...input,
      confirmation: JSON.parse(preview.stdout).confirmation,
    });
    expect(created.code, created.stderr).toBe(0);
    const id = JSON.parse(created.stdout).id;
    const printed = await command(["connection", "oauth-prompt", "--id", id]);
    expect(printed.code, printed.stderr).toBe(0);
    const response = await fetch(
      `${installation.url}/api/management/v1/connections/${id}/oauth/guidance`,
      { headers: app.headers },
    );
    const guide = await response.json();
    expect(printed.stdout).toBe(`${guide.saved.prompt}\n`);
    expect(printed.stdout).toContain(provider.digest);
    expect(printed.stdout).toContain("H3 #38");
    for (const canary of [issued.token, input.account, input.resource]) {
      expect(printed.stdout).not.toContain(canary);
    }
  } finally {
    await app.server.stop();
  }
});
test("Calendar administrator denial and mismatched error issuer fail safely without token exchange or Calendar probes", async ({
  installation,
}) => {
  const { calendarHarness } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  try {
    const work = await h.create();
    h.upstream.oauth.controls.authorizationError = "access_denied";
    const attempt = await h.start(work.id);
    const swapped = new URL(attempt.callback);
    swapped.searchParams.set("iss", "https://foreign.example");
    const rejected = await h.complete(attempt, swapped.search);
    expect(rejected.status).not.toBe(200);
    const denied = await h.complete(attempt);
    expect(denied.status).not.toBe(200);
    expect(
      h.upstream.oauth.traffic.filter((entry) => entry.path === "/token"),
    ).toHaveLength(0);
    expect(h.upstream.calls).toHaveLength(0);
    const guidance = await h.request(`connections/${work.id}/oauth/guidance`);
    expect(guidance.body.saved.prompt).toContain(
      "Workspace admins/account protection can deny consent",
    );
    expect(
      JSON.stringify([rejected.body, denied.body, h.output()]),
    ).not.toContain("admin-denial-content-canary");
  } finally {
    await h.close();
  }
});

test("Calendar validates known envelope fields without flattening JSON or forwarding malformed and oversized partial results", async ({
  installation,
  page,
}) => {
  const { calendarHarness } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    const work = await h.create();
    await h.authorize(work.id);
    c = await h.consumer(page, [work.id]);
    const calendars = await c.item(work.id, "/users/me/calendarList");
    const events = await c.item(work.id, "/calendars/{calendarId}/events");
    const event = await c.item(
      work.id,
      "/calendars/{calendarId}/events/{eventId}",
    );
    for (const [tool, args, output] of [
      [calendars, {}, { items: ["not-an-object"] }],
      [events, { path: { calendarId: "primary" } }, { nextPageToken: 7 }],
      [
        event,
        { path: { calendarId: "primary", eventId: "x" } },
        { status: "cancelled" },
      ],
      [event, { path: { calendarId: "primary", eventId: "x" } }, { id: 7 }],
    ] as const) {
      h.upstream.controls.output = output;
      const result = await c.call(tool, args);
      expect(result.error?.data.code).toBe("UPSTREAM_INVALID_RESULT");
      expect(result.result).toBeUndefined();
    }
    h.upstream.controls.output = {
      id: "x",
      padding: "calendar-content-limit-canary".repeat(170_000),
    };
    const oversized = await c.call(event, {
      path: { calendarId: "primary", eventId: "x" },
    });
    expect(oversized.error).toBeDefined();
    expect(oversized.result).toBeUndefined();
    expect(JSON.stringify(oversized)).not.toContain(
      "calendar-content-limit-canary",
    );
    expect(h.upstream.calls).toHaveLength(5);
    h.upstream.controls.output = {};
    const annotation = await c.call(events, {
      path: { calendarId: "primary" },
      query: { timeMin: "provider-validates-RFC3339" },
    });
    expect(annotation.result.structuredContent).toEqual({});
    expect(h.upstream.calls.at(-1)?.url).toBe(
      "/calendar/v3/calendars/primary/events?timeMin=provider-validates-RFC3339",
    );
  } finally {
    await c?.client.close();
    await h.close();
  }
});
test("Calendar expired seven-day Testing consent requires reconnect after consumer refresh and never starts new provider consent", async ({
  installation,
  page,
}) => {
  const { calendarHarness } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  let c: Awaited<ReturnType<typeof h.consumer>> | undefined;
  try {
    const work = await h.create();
    await h.authorize(work.id);
    c = await h.consumer(page, [work.id]);
    const calendarListTool = await c.item(work.id, "/users/me/calendarList");
    await installation.advanceClock(7 * 86400_000 + 1000);
    const response = await c.client.refresh(
      c.tokens.refresh_token,
      c.group.resource,
    );
    expect(response.status).toBe(200);
    const refreshedTokens = await response.json();
    Object.assign(c.tokens, refreshedTokens);
    // Controlled provider expiry: a Testing refresh grant is now invalid.
    h.upstream.oauth.controls.tokenMode = "invalid";
    const result = await c.call(calendarListTool, {});
    expect(result.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect(h.upstream.calls).toHaveLength(0);
    expect(
      h.upstream.oauth.traffic.filter(
        (entry) => entry.body.get("grant_type") === "refresh_token",
      ),
    ).toHaveLength(1);
    expect(
      h.upstream.oauth.traffic.filter((entry) => entry.path === "/authorize"),
    ).toHaveLength(1);
    expect(JSON.stringify([result, h.output()])).not.toContain("secret-canary");
  } finally {
    await c?.client.close();
    await h.close();
  }
});
test("a pinned Calendar recipe rejects unreviewed scope, fixed-parameter and metadata changes before OAuth traffic", async ({
  installation,
}) => {
  const { calendarHarness, calendarScopes } = await import("./calendar.js");
  const h = await calendarHarness(installation);
  try {
    const fresh = await h.create("Calendar Fresh");
    const work = await h.create();
    await h.authorize(work.id);
    const observed = await h.request(`connections/${work.id}`);
    const traffic = h.upstream.oauth.traffic.length;
    for (const id of [fresh.id, work.id]) {
      const current = await h.request(`connections/${id}`);
      for (const change of [
        {
          scopes: [
            ...calendarScopes,
            "https://www.googleapis.com/auth/calendar",
          ],
        },
        {
          authorizationParameters: {
            ...h.oauthSetup.authorizationParameters,
            include_granted_scopes: "true",
          },
        },
        { authorizationParameters: {} },
        { metadataEndpoint: undefined },
        {
          metadataEndpoint: {
            ...h.oauthSetup.metadataEndpoint,
            url: `${h.upstream.oauth.origin}/unreviewed-metadata`,
          },
        },
        { issuerResponseParameterSupported: false },
        { appId: "unreviewed-binding" },
        { issuer: `${h.upstream.oauth.origin}/unreviewed-issuer` },
        {
          authorizationEndpoint: {
            ...h.oauthSetup.authorizationEndpoint,
            url: `${h.upstream.oauth.origin}/unreviewed-authorize`,
          },
        },
        {
          tokenEndpoint: {
            ...h.oauthSetup.tokenEndpoint,
            url: `${h.upstream.oauth.origin}/unreviewed-token`,
          },
        },
      ]) {
        const result = await h.request(`connections/${id}/oauth/setup`, {
          revision: current.body.revision,
          setup: { ...h.oauthSetup, ...change },
        });
        expect(result.status).not.toBe(200);
        expect(h.upstream.oauth.traffic).toHaveLength(traffic);
      }
    }
    const retained = await h.request(`connections/${work.id}/oauth`);
    expect(retained.body.status).toBe("ready");
    expect(retained.body.revision).toBe(observed.body.revision);
    expect(retained.body.setup.scopes).toEqual(calendarScopes);
    const configured = await h.request(`connections/${fresh.id}/oauth/setup`, {
      revision: fresh.revision,
      setup: {
        ...h.oauthSetup,
        clientId: "owner-client",
        clientSecret: "owner-app-secret-canary",
      },
    });
    expect(configured.status, JSON.stringify(configured.body)).toBe(200);
    expect(configured.body.clientId).toBe("owner-client");
    expect(configured.body.setup.tokenEndpoint.network).toBe("internal");
    expect(
      h.upstream.oauth.traffic.slice(traffic).map((entry) => entry.path),
    ).toEqual(["/metadata"]);
    expect(h.upstream.calls).toHaveLength(0);
  } finally {
    await h.close();
  }
});
