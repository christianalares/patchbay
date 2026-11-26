import { catalogHarness, definition } from "./catalog.js";
import { controlledClient } from "./consumer-client.js";
import { expect, test } from "./installation.js";
import { browserHeaders } from "./management.js";
import { updateRpc } from "./provider-updates.js";
import { upstreamOAuthFixture } from "./upstream-oauth.js";

function oauthDefinition(
  upstream: Awaited<ReturnType<typeof upstreamOAuthFixture>>,
  appId = "controlled-shared-app",
  scopes = ["read"],
) {
  const setup = { ...upstream.setup("work"), appId, scopes };
  const {
    clientId: _client,
    clientSecret: _secret,
    metadataEndpoint: _metadata,
    resourceMetadataEndpoint: _resourceMetadata,
    ...publicSetup
  } = setup;
  return {
    ...definition("oauth-notes", 1, upstream.resource.endpoint),
    setups: [
      {
        ...definition().setups[0],
        target: {
          url: upstream.resource.endpoint,
          protocolVersion: "2026-07-28",
        },
        authentication: {
          type: "oauth-code",
          setup: {
            ...publicSetup,
            authorizationEndpoint: setup.authorizationEndpoint.url,
            tokenEndpoint: setup.tokenEndpoint.url,
          },
        },
      },
    ],
  };
}
async function post(
  url: string,
  headers: Record<string, string>,
  input?: unknown,
) {
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(input ?? {}),
  });
  const responseBody = await response.json();
  return { response, body: responseBody };
}
async function complete(
  upstream: Awaited<ReturnType<typeof upstreamOAuthFixture>>,
  started: Awaited<ReturnType<typeof post>>,
  cookie: string,
  origin: string,
) {
  const receipt = started.body.authorization ?? started.body;
  const flow = started.response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const callback = await upstream.callback(receipt.authorizationUrl);
  const headers = browserHeaders(origin, `${cookie}; ${flow}`);
  const result = await post(
    `${callback.origin}${callback.pathname}/complete`,
    headers,
    { query: callback.search },
  );
  return { ...result, headers };
}

test("changed OAuth issuer/app/scopes apply to Work only and unchanged-binding refresh cannot be overwritten by an older prepared update", async ({
  installation,
  page,
}) => {
  test.setTimeout(60_000);
  const old = await upstreamOAuthFixture();
  const next = await upstreamOAuthFixture();
  next.controls.expiresIn = 120;
  const h = await catalogHarness(installation);
  let server = h.server;
  const client = await controlledClient(installation.url);
  try {
    await server.stop();
    server = installation.serve([
      "--origin",
      installation.url,
      "--dev-consumer-oauth",
      "--dev-catalog",
      "--dev-upstream-oauth",
    ]);
    await server.ready();
    const base = `${installation.url}/api/management/v1`;
    // This older recipe deliberately leaves metadata URLs unspecified. Owner
    // setup may add separately approved discovery endpoints under D6/D5.
    const providerResponse = await h.request(
      "/local/import",
      oauthDefinition(old),
    );
    let provider = providerResponse.body;
    async function create(name: string, account: string) {
      const input = {
        origin: "local",
        providerId: provider.providerId,
        revision: provider.revision,
        digest: provider.digest,
        setupId: "remote",
        name,
        network: "internal",
        allowPlaintextCredentials: true,
        acknowledgeStale: false,
        account: `Unverified ${account}`,
        resource: "Work resources",
      };
      const preview = await h.request("/create/preview", input);
      const created = await h.request("/create", {
        ...input,
        confirmation: preview.body.confirmation,
      });
      expect(created.status).toBe(200);
      const configured = await post(
        `${base}/connections/${created.body.id}/oauth/setup`,
        h.headers,
        { revision: created.body.revision, setup: old.setup("work") },
      );
      expect(configured.response.status).toBe(200);
      expect(configured.body.setup.metadataEndpoint.url).toBe(
        `${old.origin}/metadata`,
      );
      expect(configured.body.setup.resourceMetadataEndpoint.url).toBe(
        `${old.origin}/resource-metadata`,
      );
      const started = await post(
        `${base}/connections/${created.body.id}/oauth/start`,
        h.headers,
        { revision: configured.body.revision },
      );
      old.controls.account = account;
      const staged = await complete(old, started, h.cookie, installation.url);
      expect(staged.response.status).toBe(200);
      const applied = await post(
        `${base}/connections/${created.body.id}/oauth/confirm`,
        staged.headers,
        {
          revision: configured.body.revision,
          attemptId: staged.body.attemptId,
          confirmUnverifiedAccount: true,
        },
      );
      expect(applied.response.status).toBe(200);
      return { ...created.body, revision: applied.body.revision, input };
    }
    const work = await create("Work", "work");
    const personal = await create("Private", "private");
    const read = async (id: string) => {
      const response = await fetch(`${base}/connections/${id}`, {
        headers: h.headers,
      });
      return response.json();
    };
    const nextDefinition = oauthDefinition(next, "new-app", ["read", "write"]);
    const imported = await fetch(
      `${base}/catalog/local/import?providerId=${provider.providerId}&revision=${provider.revision}`,
      {
        method: "POST",
        headers: h.headers,
        body: JSON.stringify(nextDefinition),
      },
    );
    const importedBody = await imported.json();
    provider = importedBody;
    expect(imported.status).toBe(200);
    const selection = {
      ...work.input,
      id: work.id,
      connectionRevision: work.revision,
      revision: provider.revision,
      digest: provider.digest,
    };
    const preview = await h.request("/update/preview", selection);
    const setup = {
      ...next.setup("work"),
      appId: "new-app",
      clientId: "new-client",
      scopes: ["read", "write"],
    };
    const invalid = await post(`${base}/catalog/update/prepare`, h.headers, {
      ...selection,
      confirmation: preview.body.confirmation,
      oauthSetup: { ...setup, issuer: old.origin },
    });
    expect(invalid.response.status).not.toBe(200);
    expect(next.traffic.filter((c) => c.path === "/token")).toHaveLength(0);
    const started = await post(`${base}/catalog/update/prepare`, h.headers, {
      ...selection,
      confirmation: preview.body.confirmation,
      oauthSetup: setup,
    });
    expect(started.response.status, JSON.stringify(started.body)).toBe(200);
    const staged = await complete(next, started, h.cookie, installation.url);
    expect(staged.response.status).toBe(200);
    const apply = {
      id: work.id,
      connectionRevision: work.revision,
      attemptId: started.body.attemptId,
      oauthAttemptId: staged.body.attemptId,
      confirmation: preview.body.confirmation,
      acknowledgeStale: false,
      confirmUnverifiedAccount: true,
    };
    const missingScopes = await post(
      `${base}/catalog/update/apply`,
      staged.headers,
      apply,
    );
    expect(missingScopes.body.error.code).toBe("UPSTREAM_OAUTH_SCOPES_MISSING");
    const connectionState = await read(work.id);
    expect(connectionState.catalog.applied.digest).toBe(
      work.catalog.applied.digest,
    );
    for (const connection of [work, personal]) {
      const connectionProbe = await post(
        `${base}/connections/${connection.id}/probe`,
        h.headers,
      );
      expect(connectionProbe.response.status).toBe(200);
    }
    next.controls.scope = "read write";
    const retry = await post(`${base}/catalog/update/prepare`, h.headers, {
      ...selection,
      confirmation: preview.body.confirmation,
      oauthSetup: setup,
    });
    const ready = await complete(next, retry, h.cookie, installation.url);
    const applied = await post(`${base}/catalog/update/apply`, ready.headers, {
      ...apply,
      attemptId: retry.body.attemptId,
      oauthAttemptId: ready.body.attemptId,
    });
    expect(applied.response.status, JSON.stringify(applied.body)).toBe(200);
    const connectionState2 = await read(personal.id);
    expect(connectionState2.catalog.applied.digest).toBe(
      personal.catalog.applied.digest,
    );
    expect(
      old.resource.calls.some(
        (c) => c.authorization === "Bearer access-private-secret-canary",
      ),
    ).toBe(true);
    expect(
      next.resource.calls.every(
        (c) => c.authorization === "Bearer access-work-secret-canary",
      ),
    ).toBe(true);
    const group = await h.group("OAuth update consumers");
    const groupResponse = await fetch(
      `${base}/access-groups/${group.id}/grants/${work.id}`,
      {
        method: "PUT",
        headers: h.headers,
        body: JSON.stringify({ revision: group.revision, mode: "all" }),
      },
    );
    expect(groupResponse.status).toBe(200);
    const tokens = await client.enroll(page, group.resource, group.password);
    const guidanceResponse = await fetch(
      `${base}/catalog/local/import?providerId=${provider.providerId}&revision=${provider.revision}`,
      {
        method: "POST",
        headers: h.headers,
        body: JSON.stringify({
          ...nextDefinition,
          summary: "New guidance only",
          setups: nextDefinition.setups.map((setup) => {
            return {
              ...setup,
              guidance: {
                prerequisites: [],
                steps: [
                  {
                    id: "revised",
                    text: "Applied guidance revision marker",
                    values: [],
                  },
                ],
              },
            };
          }),
        }),
      },
    );
    const guidanceResponseBody = await guidanceResponse.json();
    provider = guidanceResponseBody;
    const current = await read(work.id);
    const guidanceInput = {
      ...selection,
      connectionRevision: current.revision,
      revision: provider.revision,
      digest: provider.digest,
    };
    const guidancePreview = await h.request("/update/preview", guidanceInput);
    expect(guidancePreview.body.changes.execution).toBe(false);
    const held = await h.request("/update/prepare", {
      ...guidanceInput,
      confirmation: guidancePreview.body.confirmation,
    });
    expect(held.status).toBe(200);
    await installation.advanceClock(61_000);
    next.controls.holdToken = true;
    const searching = updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
    );
    await expect
      .poll(() => {
        return next.traffic.filter((c) => {
          return (
            c.path === "/token" && c.body.get("grant_type") === "refresh_token"
          );
        }).length;
      })
      .toBe(1);
    const publication = await h.request("/update/apply", {
      id: work.id,
      connectionRevision: current.revision,
      attemptId: held.body.attemptId,
      confirmation: guidancePreview.body.confirmation,
      acknowledgeStale: false,
      confirmUnverifiedAccount: true,
    });
    expect(publication.status, JSON.stringify(publication.body)).toBe(200);
    const guideResponse = await fetch(
      `${base}/connections/${work.id}/oauth/guidance`,
      { headers: h.headers },
    );
    const guide = await guideResponse.json();
    expect(guide.applied.prompt).toContain("Applied guidance revision marker");
    next.controls.holdToken = false;
    next.release();
    const result = await searching;
    expect(result.result, JSON.stringify(result)).toBeDefined();
    const connectionProbe2 = await post(
      `${base}/connections/${work.id}/probe`,
      h.headers,
    );
    expect(connectionProbe2.response.status).toBe(200);
    expect(next.resource.calls.at(-1)?.authorization).toBe(
      "Bearer access-work-rotated-secret-canary",
    );
    expect(
      next.traffic.filter(
        (c) =>
          c.path === "/token" && c.body.get("grant_type") === "refresh_token",
      ),
    ).toHaveLength(1);
    // A second routine refresh is held while the Owner changes the auth scheme.
    await installation.advanceClock(61_000);
    next.controls.holdToken = true;
    const oldGrantSearch = updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
    );
    await expect
      .poll(() => {
        return next.traffic.filter((call) => {
          return (
            call.path === "/token" &&
            call.body.get("grant_type") === "refresh_token"
          );
        }).length;
      })
      .toBe(2);
    const staticDefinition = {
      ...nextDefinition,
      setups: nextDefinition.setups.map((setup) => {
        return {
          ...setup,
          authentication: { type: "bearer" },
        };
      }),
    };
    const staticImportResponse = await fetch(
      `${base}/catalog/local/import?providerId=${provider.providerId}&revision=${provider.revision}`,
      {
        method: "POST",
        headers: h.headers,
        body: JSON.stringify(staticDefinition),
      },
    );
    const staticProvider = await staticImportResponse.json();
    expect(staticImportResponse.status).toBe(200);
    const beforeStatic = await read(work.id);
    const staticInput = {
      ...selection,
      connectionRevision: beforeStatic.revision,
      revision: staticProvider.revision,
      digest: staticProvider.digest,
      secret: "replacement-static-secret-canary",
    };
    const staticPreview = await h.request("/update/preview", staticInput);
    const staticPreparation = await h.request("/update/prepare", {
      ...staticInput,
      confirmation: staticPreview.body.confirmation,
    });
    expect(
      staticPreparation.status,
      JSON.stringify(staticPreparation.body),
    ).toBe(200);
    const staticPublication = await h.request("/update/apply", {
      id: work.id,
      connectionRevision: beforeStatic.revision,
      attemptId: staticPreparation.body.attemptId,
      confirmation: staticPreview.body.confirmation,
      acknowledgeStale: false,
      confirmUnverifiedAccount: true,
    });
    expect(
      staticPublication.status,
      JSON.stringify(staticPublication.body),
    ).toBe(200);
    next.controls.holdToken = false;
    next.release();
    const obsoleteSearch = await oldGrantSearch;
    expect(obsoleteSearch.error).toBeDefined();
    const staticProbe = await post(
      `${base}/connections/${work.id}/probe`,
      h.headers,
    );
    expect(staticProbe.response.status, JSON.stringify(staticProbe.body)).toBe(
      200,
    );
    const staticSearch = await updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      { connectionId: work.id },
    );
    const staticTool = staticSearch.result.structuredContent.items[0];
    const staticCall = await updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.call",
      {
        connectionId: work.id,
        toolId: staticTool.toolId,
        definitionFingerprint: staticTool.definitionFingerprint,
        arguments: { query: "fresh static binding" },
      },
    );
    expect(staticCall.result.content).toEqual([
      { type: "text", text: "Selected account result" },
    ]);
    expect(next.resource.calls.at(-1)?.authorization).toBe(
      "Bearer replacement-static-secret-canary",
    );
    expect(
      JSON.stringify([
        preview.body,
        staged.body,
        applied.body,
        publication.body,
      ]),
    ).not.toContain("secret-canary");
  } finally {
    next.release();
    await client.close();
    await server.stop();
    await h.close();
    await old.close();
    await next.close();
  }
});
