import { providerDefinitionSchema } from "@patchbay/contracts";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test } from "./installation.js";
import { issue } from "./management.js";
import {
  notionHarness,
  notionHeaders,
  pageFilter,
  privateToken,
  replacementToken,
  workToken,
} from "./notion.js";
import { updateRpc } from "./provider-updates.js";
import { externalSearchItems } from "./search-inventory.js";

test("Notion read descriptions do not classify tools or bypass live Owner group policy", async ({
  installation,
  page,
}) => {
  const h = await notionHarness(installation, page);
  try {
    const item = await h.item(h.work.id, "GET", "/pages/{page_id}");
    await h.grant(h.both, h.work.id, "read-only");
    const path = `access-groups/${h.both.id}/grants/${h.work.id}/tools`;
    const inventory = await h.request(path);
    const tool = inventory.body.tools.find(
      (entry: { id: string }) => entry.id === item.toolId,
    );
    expect(tool.classification).toMatchObject({
      value: "unknown",
      provenance: "unreviewed",
    });
    const denied = await h.call(item, {
      headers: notionHeaders,
      path: { page_id: "work-root" },
    });
    expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.requests).toHaveLength(0);
    const classified = await h.request(
      `connections/${h.work.id}/tools/${tool.id}/classification`,
      {
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        classificationRevision: tool.classificationRevision,
        classification: "read-only",
      },
      "PUT",
    );
    expect(classified.status).toBe(200);
    const allowed = await h.call(item, {
      headers: notionHeaders,
      path: { page_id: "work-root" },
    });
    expect(allowed.result.structuredContent.id).toBe("work-root");
    const current = await h.request(path);
    const blocked = await h.request(
      `${path}/${tool.id}`,
      {
        revision: current.body.revision,
        definitionFingerprint: tool.fingerprint,
        observationRevision: tool.observationRevision,
        blocked: true,
      },
      "PUT",
    );
    expect(blocked.status).toBe(200);
    const cachedDenied = await h.call(item, {
      headers: notionHeaders,
      path: { page_id: "work-root" },
    });
    expect(cachedDenied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    expect(h.upstream.requests).toHaveLength(1);
  } finally {
    await h.close();
  }
});

test("Notion CLI creates from the released recipe and prints the same safe applied guidance", async ({
  installation,
}) => {
  const { join } = await import("node:path");
  const app = await consumerInstallation(installation);
  const cliDir = join(installation.directory, "notion-cli");
  try {
    const issued = await issue(
      installation.url,
      app.cookie,
      "Notion setup CLI",
    );
    const login = await installation
      .launch(
        [
          "auth",
          "login",
          "--url",
          installation.url,
          "--profile",
          "notion",
          "--cli-dir",
          cliDir,
          "--token-stdin",
        ],
        false,
        issued.token,
      )
      .result();
    expect(login.code).toBe(0);
    async function command(operation: string, input?: unknown, json = true) {
      return installation
        .launch(
          [
            "catalog",
            operation,
            "--profile",
            "notion",
            "--cli-dir",
            cliDir,
            ...(json ? ["--json"] : []),
            ...(input === undefined ? [] : ["--input-stdin"]),
          ],
          false,
          input === undefined ? undefined : JSON.stringify(input),
        )
        .result();
    }
    const listing = await command("list");
    expect(listing.code).toBe(0);
    const provider = JSON.parse(listing.stdout).providers.find(
      (entry: { origin: string; providerId: string }) =>
        entry.origin === "bundled" && entry.providerId === "notion",
    );
    const selection = {
      origin: provider.origin,
      providerId: provider.providerId,
      revision: provider.revision,
      digest: provider.digest,
      setupId: "internal-rest",
    };
    const previewGuide = await command("setup-guidance", selection);
    expect(previewGuide.code, previewGuide.stderr).toBe(0);
    expect(JSON.parse(previewGuide.stdout)).toMatchObject({
      mode: "catalog-preview",
      origin: installation.url,
      callback: null,
    });
    const input = {
      ...selection,
      name: "CLI Notion Private",
      account: "private-account-note-canary",
      resource: "private-page-root-note-canary",
      network: "public",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
      secret: privateToken,
    };
    const preview = await command("create-preview", input);
    expect(preview.code).toBe(0);
    const created = await command("create", {
      ...input,
      confirmation: JSON.parse(preview.stdout).confirmation,
    });
    expect(created.code, created.stderr).toBe(0);
    const connection = JSON.parse(created.stdout);
    const prompt = await command("setup-prompt", { id: connection.id }, false);
    expect(prompt.code).toBe(0);
    const guideResponse = await fetch(
      `${installation.url}/api/management/v1/catalog/guidance`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify({ id: connection.id }),
      },
    );
    const guide = await guideResponse.json();
    expect(prompt.stdout).toBe(`${guide.prompt}\n`);
    for (const canary of [
      privateToken,
      issued.token,
      input.account,
      input.resource,
    ]) {
      expect(prompt.stdout).not.toContain(canary);
    }
    const invalid = await command("create", {
      ...input,
      confirmation: `sha256:${"0".repeat(64)}`,
      secret: "failed-token-canary\n",
    });
    expect(invalid.code).not.toBe(0);
    expect(invalid.stderr).not.toContain("failed-token-canary");
    const anonymous = await fetch(
      `${installation.url}/api/management/v1/catalog/guidance`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: connection.id }),
      },
    );
    expect(anonymous.status).toBe(403);
    const sameOriginAnonymous = await fetch(
      `${installation.url}/api/management/v1/catalog/guidance`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: installation.url,
          "X-Patchbay-Request": "1",
        },
        body: JSON.stringify({ id: connection.id }),
      },
    );
    expect(sameOriginAnonymous.status).toBe(401);
    const foreign = await fetch(
      `${installation.url}/api/management/v1/catalog/guidance`,
      {
        method: "POST",
        headers: { ...app.headers, Origin: "https://foreign.example" },
        body: JSON.stringify({ id: connection.id }),
      },
    );
    expect(foreign.status).toBe(403);
  } finally {
    await app.server.stop();
  }
});

test("static Notion guidance remains pinned when an available local revision changes", async ({
  installation,
  page,
}) => {
  const h = await notionHarness(installation, page);
  try {
    const before = await h.request("catalog/guidance", { id: h.work.id });
    const definition = JSON.parse(h.provider.definitionJson);
    definition.setups[0].guidance.steps[0].text =
      "Candidate-only reference; visit https://unfetched.example/ setup-reference-canary";
    const edited = await h.request(
      `catalog/local/import?providerId=${h.provider.providerId}&revision=${h.provider.revision}`,
      definition,
    );
    expect(edited.status).toBe(200);
    const candidate = await h.request("catalog/guidance", {
      origin: "local",
      providerId: edited.body.providerId,
      revision: edited.body.revision,
      digest: edited.body.digest,
      setupId: "internal-rest",
    });
    expect(candidate.body.prompt).toContain("setup-reference-canary");
    expect(candidate.body.prompt).toContain("BEGIN UNTRUSTED SETUP REFERENCE");
    const applied = await h.request("catalog/guidance", { id: h.work.id });
    expect(applied.body).toEqual(before.body);
    expect(applied.body.prompt).not.toContain("setup-reference-canary");
    expect(h.upstream.requests).toHaveLength(0);
    const consumerGuide = await fetch(
      `${installation.url}/api/management/v1/catalog/guidance`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${h.tokens.access_token}`,
        },
        body: JSON.stringify({ id: h.work.id }),
      },
    );
    expect(consumerGuide.status).toBe(401);
  } finally {
    await h.close();
  }
});

test("Notion response envelope validation rejects wrong known fields without forwarding partial content", async ({
  installation,
  page,
}) => {
  const h = await notionHarness(installation, page);
  try {
    const pageTool = await h.item(h.work.id, "GET", "/pages/{page_id}");
    for (const body of [
      {
        object: "block",
        id: "work-root",
        secret_content: "invalid-content-canary",
      },
      { object: "page", id: 17 },
      { object: "page", id: "work-root", properties: [] },
    ]) {
      h.upstream.controls.body = body;
      const failed = await h.call(pageTool, {
        headers: notionHeaders,
        path: { page_id: "work-root" },
      });
      expect(failed.error?.data.code).toBe("UPSTREAM_INVALID_RESULT");
      expect(JSON.stringify(failed)).not.toContain("invalid-content-canary");
    }
    const search = await h.item(h.work.id, "POST", "/search");
    for (const body of [
      { results: [], has_more: false },
      {
        results: ["invalid-content-canary"],
        has_more: false,
        next_cursor: null,
      },
      { results: [], has_more: "false", next_cursor: null },
      { results: [], has_more: false, next_cursor: 17 },
    ]) {
      h.upstream.controls.body = body;
      const failed = await h.call(search, {
        headers: notionHeaders,
        body: { filter: pageFilter },
      });
      expect(failed.error?.data.code).toBe("UPSTREAM_INVALID_RESULT");
    }
    expect(h.upstream.requests).toHaveLength(7);
  } finally {
    await h.close();
  }
});

test("two Notion integrations keep local group grants separate from provider page and overlapping-parent grants", async ({
  installation,
  page,
}) => {
  const h = await notionHarness(installation, page);
  const restrictedClient = await controlledClient(
    installation.url,
    "Work-only consumer",
  );
  try {
    expect(h.upstream.requests).toHaveLength(0);
    const inventory = await h.items();
    expect(inventory).toHaveLength(6);
    const workPage = await h.item(h.work.id, "GET", "/pages/{page_id}");
    const privatePage = await h.item(h.personal.id, "GET", "/pages/{page_id}");
    expect(workPage.toolName).toBe(privatePage.toolName);
    expect(workPage.toolId).not.toBe(privatePage.toolId);
    const work = await h.call(workPage, {
      headers: notionHeaders,
      path: { page_id: "work-root" },
    });
    const personal = await h.call(privatePage, {
      headers: notionHeaders,
      path: { page_id: "private-root" },
    });
    expect(work.result.structuredContent.workspace_marker).toBe(
      "work-workspace",
    );
    expect(personal.result.structuredContent.workspace_marker).toBe(
      "private-workspace",
    );
    expect(
      h.upstream.requests.map((request) => request.headers.authorization),
    ).toEqual([`Bearer ${workToken}`, `Bearer ${privateToken}`]);
    const group = await h.group("Work-only Notion");
    await h.grant(group, h.work.id);
    const tokens = await restrictedClient.enroll(
      page,
      group.resource,
      group.password,
    );
    const search = await updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
    );
    const external = externalSearchItems(search.result.structuredContent.items);
    expect(external).toHaveLength(3);
    expect(
      external.every(
        (item: { connectionId: string }) => item.connectionId === h.work.id,
      ),
    ).toBe(true);
    const hidden = await updateRpc(
      group.resource,
      tokens.access_token,
      "patchbay.search",
      { connectionId: h.personal.id },
    );
    expect(hidden.error?.data.code).toBe("TOOL_UNAVAILABLE");
    const beforeDenial = h.upstream.requests.length;
    for (const name of ["patchbay.describe", "patchbay.call"]) {
      const denied = await updateRpc(
        group.resource,
        tokens.access_token,
        name,
        {
          connectionId: h.personal.id,
          toolId: privatePage.toolId,
          ...(name === "patchbay.call"
            ? {
                definitionFingerprint: privatePage.definitionFingerprint,
                arguments: {
                  path: { page_id: "private-root" },
                  headers: notionHeaders,
                },
              }
            : {}),
        },
      );
      expect(denied.error?.data.code).toBe("TOOL_UNAVAILABLE");
    }
    expect(h.upstream.requests).toHaveLength(beforeDenial);
    // A permitted Work tool with a guessed Private page is a provider-side denial,
    // independent of the preceding Patchbay Connection-policy denials.
    const unshared = await h.call(workPage, {
      headers: notionHeaders,
      path: { page_id: "private-root" },
    });
    expect(unshared.error?.data.code).toBe("UPSTREAM_UNAVAILABLE");
    expect(h.upstream.requests).toHaveLength(beforeDenial + 1);
    for (const tool of [workPage, privatePage]) {
      const overlap = await h.call(tool, {
        headers: notionHeaders,
        path: { page_id: "overlap-child" },
      });
      expect(overlap.result.structuredContent.id).toBe("overlap-child");
    }
    await h.server.stop();
    const restarted = h.serve();
    await restarted.ready();
    try {
      const afterRestart = await h.items();
      expect(afterRestart).toEqual(inventory);
      const continued = await h.call(workPage, {
        headers: notionHeaders,
        path: { page_id: "work-root" },
      });
      expect(continued.result.structuredContent.workspace_marker).toBe(
        "work-workspace",
      );
      const restrictedAfterRestart = await updateRpc(
        group.resource,
        tokens.access_token,
        "patchbay.call",
        {
          toolId: workPage.toolId,
          definitionFingerprint: workPage.definitionFingerprint,
          connectionId: h.work.id,
          arguments: { path: { page_id: "work-root" }, headers: notionHeaders },
        },
      );
      expect(
        restrictedAfterRestart.result.structuredContent.workspace_marker,
      ).toBe("work-workspace");
      expect(h.upstream.requests.at(-1)?.headers.authorization).toBe(
        `Bearer ${workToken}`,
      );
    } finally {
      await restarted.stop();
    }
  } finally {
    await restrictedClient.close();
    await h.close();
  }
});

test("Notion uses the exact released request subset and rejects undeclared or invalid arguments before dispatch", async ({
  installation,
  page,
}) => {
  const h = await notionHarness(installation, page);
  try {
    const search = await h.item(h.work.id, "POST", "/search");
    const pageTool = await h.item(h.work.id, "GET", "/pages/{page_id}");
    const children = await h.item(
      h.work.id,
      "GET",
      "/blocks/{block_id}/children",
    );
    for (const args of [
      { body: { filter: pageFilter } },
      {
        headers: { "Notion-Version": "2025-09-03" },
        body: { filter: pageFilter },
      },
      { headers: notionHeaders, body: {} },
      {
        headers: notionHeaders,
        body: { filter: { property: "object", value: "data_source" } },
      },
      {
        headers: notionHeaders,
        body: { filter: { ...pageFilter, in_trash: false } },
      },
      {
        headers: notionHeaders,
        body: { filter: pageFilter, sort: { direction: "ascending" } },
      },
      { headers: notionHeaders, body: { filter: pageFilter, page_size: 101 } },
      { headers: notionHeaders, body: { filter: pageFilter, page_size: 0 } },
      { headers: notionHeaders, body: { filter: pageFilter, page_size: "1" } },
      {
        headers: { ...notionHeaders, Authorization: "caller-token-canary" },
        body: { filter: pageFilter },
      },
    ]) {
      const rejected = await h.call(search, args);
      expect(rejected.error?.data.code, JSON.stringify(args)).toBe(
        "INPUT_INVALID",
      );
    }
    for (const args of [
      { headers: notionHeaders, path: { page_id: "" } },
      { headers: notionHeaders, path: { page_id: "../private-root" } },
      {
        headers: notionHeaders,
        path: { page_id: "work-root" },
        query: { page_size: 1 },
      },
      { headers: notionHeaders, path: { page_id: "work-root" }, body: {} },
    ]) {
      const rejected = await h.call(pageTool, args);
      expect(rejected.error?.data.code).toBe("INPUT_INVALID");
    }
    for (const args of [
      { headers: notionHeaders, path: { block_id: "" } },
      {
        headers: notionHeaders,
        path: { block_id: "work-root" },
        query: { page_size: 101 },
      },
      {
        headers: notionHeaders,
        path: { block_id: "work-root" },
        query: { unknown: true },
      },
      { headers: notionHeaders, path: { block_id: "work-root" }, body: {} },
    ]) {
      const rejected = await h.call(children, args);
      expect(rejected.error?.data.code).toBe("INPUT_INVALID");
    }
    expect(h.upstream.requests).toHaveLength(0);
    const called = await h.call(search, {
      headers: notionHeaders,
      body: { filter: pageFilter, query: "A title +", page_size: 100 },
    });
    expect(called.result.structuredContent.results[0].id).toBe("work-root");
    expect(h.upstream.requests).toHaveLength(1);
    expect(h.upstream.requests[0]).toMatchObject({
      method: "POST",
      url: "/v1/search",
      headers: {
        authorization: `Bearer ${workToken}`,
        "notion-version": "2026-03-11",
        "content-type": "application/json",
      },
    });
    expect(JSON.parse(h.upstream.requests[0]?.body ?? "")).toEqual({
      filter: pageFilter,
      query: "A title +",
      page_size: 100,
    });
    expect(h.upstream.requests[0]?.headers.cookie).toBeUndefined();
    const escaped = await h.call(pageTool, {
      headers: notionHeaders,
      path: { page_id: "work-root +" },
    });
    expect(escaped.result.structuredContent.id).toBe("work-root +");
    expect(h.upstream.requests[1]?.url).toBe("/v1/pages/work-root%20%2B");
  } finally {
    await h.close();
  }
});

test("Notion preserves rich page and block JSON with explicit cursor and child walks only", async ({
  installation,
  page,
}) => {
  const h = await notionHarness(installation, page);
  try {
    const search = await h.item(h.work.id, "POST", "/search");
    const first = await h.call(search, {
      headers: notionHeaders,
      body: { filter: pageFilter },
    });
    expect(first.result.structuredContent).toMatchObject({
      has_more: true,
      next_cursor: "work-cursor +",
    });
    expect(h.upstream.requests).toHaveLength(1);
    const second = await h.call(search, {
      headers: notionHeaders,
      body: {
        filter: pageFilter,
        start_cursor: first.result.structuredContent.next_cursor,
      },
    });
    expect(second.result.structuredContent).toMatchObject({
      has_more: false,
      next_cursor: null,
    });
    expect(JSON.parse(h.upstream.requests[1]?.body ?? "")).toEqual({
      filter: pageFilter,
      start_cursor: "work-cursor +",
    });
    const pageTool = await h.item(h.work.id, "GET", "/pages/{page_id}");
    const read = await h.call(pageTool, {
      headers: notionHeaders,
      path: { page_id: "work-root" },
    });
    expect(read.result.structuredContent).toMatchObject({
      object: "page",
      id: "work-root",
      in_trash: false,
      future_provider_field: { preserve: [null, true, "rich-json"] },
      properties: {
        title: {
          title: [
            {
              plain_text: "work-page-content-canary",
              text: { content: "Rich title" },
            },
          ],
        },
      },
    });
    expect(h.upstream.requests[2]).toMatchObject({
      method: "GET",
      url: "/v1/pages/work-root",
      body: "",
    });
    const children = await h.item(
      h.work.id,
      "GET",
      "/blocks/{block_id}/children",
    );
    const blocks = await h.call(children, {
      headers: notionHeaders,
      path: { block_id: "work-root" },
      query: { page_size: 1 },
    });
    expect(blocks.result.structuredContent).toMatchObject({
      next_cursor: "work-blocks +",
      has_more: true,
      results: [
        {
          id: "work-nested",
          has_children: true,
          paragraph: {
            rich_text: [{ text: { content: "work-block-content-canary" } }],
          },
        },
      ],
    });
    expect(h.upstream.requests).toHaveLength(4);
    const next = await h.call(children, {
      headers: notionHeaders,
      path: { block_id: "work-root" },
      query: {
        start_cursor: blocks.result.structuredContent.next_cursor,
        page_size: 100,
      },
    });
    expect(next.result.structuredContent.next_cursor).toBeNull();
    expect(h.upstream.requests[4]?.url).toBe(
      "/v1/blocks/work-root/children?start_cursor=work-blocks%20%2B&page_size=100",
    );
    const nested = await h.call(children, {
      headers: notionHeaders,
      path: { block_id: "work-nested" },
    });
    expect(nested.result.structuredContent.has_more).toBe(false);
    expect(h.upstream.requests).toHaveLength(6);
    expect(h.upstream.requests[5]?.url).toBe("/v1/blocks/work-nested/children");
  } finally {
    await h.close();
  }
});

test("Notion failures never replay or borrow a sibling token and safe diagnostics exclude content", async ({
  installation,
  page,
}) => {
  const h = await notionHarness(installation, page);
  try {
    let tool = await h.item(h.work.id, "GET", "/pages/{page_id}");
    const outputs: unknown[] = [];
    for (const status of [429, 403, 401]) {
      h.upstream.controls.status = status;
      const before = h.upstream.requests.length;
      const failed = await h.call(tool, {
        headers: notionHeaders,
        path: { page_id: "work-root" },
      });
      outputs.push(failed);
      expect(failed.error).toBeDefined();
      if (status === 403) {
        expect(failed.error.message).toContain(
          "Review this Connection's capabilities and resource access",
        );
      }
      if (status === 401) {
        expect(failed.error.message).toContain("Replace the saved credential");
      }
      expect(h.upstream.requests).toHaveLength(before + 1);
      expect(h.upstream.requests.at(-1)?.headers.authorization).toBe(
        `Bearer ${workToken}`,
      );
      if (status === 403) {
        // A denied credential remains contained until explicit Owner repair.
        // Reconfirming a saved copy after grant/capability review is deliberate;
        // 403 alone is not proof that its token is otherwise valid.
        const beforeRepair = h.upstream.requests.length;
        const contained = await h.call(tool, {
          headers: notionHeaders,
          path: { page_id: "work-root" },
        });
        expect(contained.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
        expect(h.upstream.requests).toHaveLength(beforeRepair);
        await h.replaceWorkToken(workToken);
        tool = await h.item(h.work.id, "GET", "/pages/{page_id}");
      }
    }
    const beforeRejected = h.upstream.requests.length;
    const rejected = await h.call(tool, {
      headers: notionHeaders,
      path: { page_id: "work-root" },
    });
    expect(rejected.error?.data.code).toBe("CONNECTION_REAUTH_REQUIRED");
    expect(h.upstream.requests).toHaveLength(beforeRejected);
    h.upstream.controls.status = 200;
    const replaced = await h.replaceWorkToken(replacementToken);
    expect(replaced.catalog.applied.digest).toBe(h.work.catalog.applied.digest);
    const oldFingerprint = await h.call(tool, {
      headers: notionHeaders,
      path: { page_id: "work-root" },
    });
    expect(oldFingerprint.error?.data.code).toBe("TOOL_DEFINITION_CHANGED");
    const replacementTool = await h.item(h.work.id, "GET", "/pages/{page_id}");
    const replacement = await h.call(replacementTool, {
      headers: notionHeaders,
      path: { page_id: "work-root" },
    });
    expect(replacement.result.structuredContent.workspace_marker).toBe(
      "work-workspace",
    );
    expect(h.upstream.requests.at(-1)?.headers.authorization).toBe(
      `Bearer ${replacementToken}`,
    );
    h.upstream.controls.loseResult = true;
    const beforeLost = h.upstream.requests.length;
    const lost = await h.call(replacementTool, {
      headers: notionHeaders,
      path: { page_id: "work-root" },
    });
    outputs.push(lost);
    expect(lost.error).toBeDefined();
    expect(h.upstream.requests).toHaveLength(beforeLost + 1);
    h.upstream.controls.loseResult = false;
    const personal = await h.item(h.personal.id, "GET", "/pages/{page_id}");
    const sibling = await h.call(personal, {
      headers: notionHeaders,
      path: { page_id: "private-root" },
    });
    expect(sibling.result.structuredContent.workspace_marker).toBe(
      "private-workspace",
    );
    const activity = await h.request("activity");
    const guide = await h.request("catalog/guidance", { id: h.work.id });
    outputs.push(activity.body, guide.body, h.server.output());
    const diagnostics = JSON.stringify(outputs);
    for (const canary of [
      workToken,
      privateToken,
      replacementToken,
      "provider-error-body-content-canary",
      "work-page-content-canary",
      "private-page-content-canary",
    ]) {
      expect(diagnostics).not.toContain(canary);
    }
  } finally {
    await h.close();
  }
});

test("Owner can manage a custom Notion token connection with safe copy guidance", async ({
  installation,
  page,
}, testInfo) => {
  const app = await consumerInstallation(installation);
  try {
    const catalogResponse = await fetch(
      `${installation.url}/api/management/v1/catalog`,
      { headers: app.headers },
    );
    const catalog = await catalogResponse.json();
    const released = catalog.providers.find(
      (entry: { origin: string; providerId: string }) => {
        return entry.origin === "bundled" && entry.providerId === "notion";
      },
    );
    const definition = providerDefinitionSchema.parse(
      JSON.parse(released.definitionJson),
    );
    definition.setups = definition.setups.filter(
      (setup) => setup.id === "internal-rest",
    );
    const imported = await fetch(
      `${installation.url}/api/management/v1/catalog/local/import`,
      {
        method: "POST",
        headers: app.headers,
        body: JSON.stringify(definition),
      },
    );
    expect(imported.status).toBe(200);
    await page.context().addCookies(
      app.cookie.split("; ").map((pair) => {
        const at = pair.indexOf("=");
        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: installation.url,
        };
      }),
    );
    await page.goto(`${installation.url}/connections`);
    await page
      .getByRole("link", { name: "Add Connection", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Notion (custom app)", exact: true })
      .click();
    const help = page.getByText("Setup help", { exact: true });
    const guidance = page.locator("details").filter({ has: help });
    await help.click();
    await guidance
      .getByRole("button", { name: "Show setup guidance", exact: true })
      .click();
    await expect(
      guidance
        .getByRole("paragraph")
        .filter({ hasText: /A Workspace Owner must provision/ }),
    ).toBeVisible();
    await expect(
      guidance
        .getByRole("paragraph")
        .filter({ hasText: /Parent\/descendant and future-child access/ }),
    ).toBeVisible();
    const prompt = page.getByLabel("Agent setup prompt");
    await expect(prompt).toHaveValue(/H2 #37/);
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"], {
        origin: installation.url,
      });
    await page
      .getByRole("button", { name: "Copy prompt to your agent", exact: true })
      .click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const displayedPrompt = await prompt.inputValue();
    expect(copied).toBe(displayedPrompt);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath("notion-desktop-guidance.png"),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath("notion-mobile-guidance.png"),
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByLabel("Connection name").fill("Notion Work");
    await page
      .getByLabel("Account or workspace", { exact: true })
      .fill("Unverified Work integration");
    await page
      .getByLabel("Pages or resources to share", { exact: true })
      .fill("Work page roots");
    const credential = page.getByLabel("Integration token", { exact: true });
    await credential.fill("notion-browser-token-canary");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Add connection", exact: true }),
    ).toBeVisible();
    const promptAfterCredentialEntry = await prompt.inputValue();
    expect(promptAfterCredentialEntry).not.toContain(
      "notion-browser-token-canary",
    );
    await page.route("**/*", async (route) => {
      if (
        route.request().method() === "POST" &&
        route.request().postData()?.includes("confirmation")
      ) {
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await page
      .getByRole("button", { name: "Add connection", exact: true })
      .click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByLabel("Connection name")).toHaveValue("Notion Work");
    await expect(credential).toHaveValue("notion-browser-token-canary");
    // Screenshots deliberately hide only the protected input, as a real password field does.
    await page.screenshot({
      path: testInfo.outputPath("notion-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath("notion-mobile.png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.unroute("**/*");
    await page
      .getByRole("button", { name: "Add connection", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Authentication", exact: true })
      .click();
    await expect(
      page.getByRole("link", { name: "Update token", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Import OpenAPI", exact: true }),
    ).toBeHidden();
    await expect(
      page.getByRole("link", { name: "Edit settings", exact: true }),
    ).toBeHidden();
    await page.getByRole("link", { name: "Update token", exact: true }).click();
    await page
      .getByLabel("New token", { exact: true })
      .fill("notion-replacement-token-canary");
    await page
      .getByRole("button", { name: "Save Connection", exact: true })
      .click();
    await expect(page.getByRole("main")).toContainText("Notion Work");
    await expect(page.getByRole("main")).not.toContainText(
      "notion-replacement-token-canary",
    );
  } finally {
    await app.server.stop();
  }
});

test("released Notion recipe is available offline and creates independently pinned static Connections", async ({
  installation,
}, testInfo) => {
  const app = await consumerInstallation(installation);
  try {
    const catalogResponse = await fetch(
      `${installation.url}/api/management/v1/catalog`,
      { headers: app.headers },
    );
    expect(catalogResponse.status).toBe(200);
    const catalog = await catalogResponse.json();
    expect(catalog.source).toMatchObject({ state: "unconfigured" });
    const provider = catalog.providers.find(
      (entry: { origin: string; providerId: string }) =>
        entry.origin === "bundled" && entry.providerId === "notion",
    );
    expect(provider).toMatchObject({
      origin: "bundled",
      providerId: "notion",
      revision: 2,
      status: "compatible",
      stale: false,
      provenance: { kind: "bundled", release: "0.1.0", keyIds: [] },
      setups: [
        {
          id: "hosted-mcp",
          profile: "mcp-http-v1",
          authentication: "oauth-code",
          endpoint: "https://mcp.notion.com/mcp",
        },
        {
          id: "internal-rest",
          profile: "openapi-json-v1",
          authentication: "bearer",
          endpoint: "https://api.notion.com/v1",
        },
      ],
    });
    expect(provider.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(provider.provenance.seedDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    const { writeFile } = await import("node:fs/promises");
    const receiptPath = testInfo.outputPath("notion-public-receipt.json");
    await writeFile(receiptPath, JSON.stringify(provider, null, 2));
    await testInfo.attach("notion-public-receipt", {
      path: receiptPath,
      contentType: "application/json",
    });
    const definition = JSON.parse(provider.definitionJson);
    const internal = definition.setups.find(
      (setup: { id: string }) => setup.id === "internal-rest",
    );
    expect(internal.requires).toEqual(["openapi-3.1"]);
    expect(internal.target.document.openapi).toBe("3.1.1");
    expect(Object.keys(internal.target.document.paths).sort()).toEqual([
      "/blocks/{block_id}/children",
      "/pages/{page_id}",
      "/search",
    ]);
    const connections = [];
    for (const name of ["Notion Private", "Notion Work"]) {
      const input = {
        origin: provider.origin,
        providerId: provider.providerId,
        revision: provider.revision,
        digest: provider.digest,
        setupId: "internal-rest",
        name,
        network: "public",
        allowPlaintextCredentials: false,
        acknowledgeStale: false,
        account: `${name}: unverified workspace/integration`,
        resource: `${name}: intended page roots`,
        secret: `${name.replaceAll(" ", "-")}-token-canary`,
      };
      const previewResponse = await fetch(
        `${installation.url}/api/management/v1/catalog/create/preview`,
        { method: "POST", headers: app.headers, body: JSON.stringify(input) },
      );
      expect(previewResponse.status).toBe(200);
      const preview = await previewResponse.json();
      expect(preview.resolved).toMatchObject({
        adapter: "openapi",
        endpoint: "https://api.notion.com/v1",
        credential: { type: "bearer" },
        oauth: null,
      });
      const createdResponse = await fetch(
        `${installation.url}/api/management/v1/catalog/create`,
        {
          method: "POST",
          headers: app.headers,
          body: JSON.stringify({
            ...input,
            confirmation: preview.confirmation,
          }),
        },
      );
      expect(createdResponse.status).toBe(200);
      const created = await createdResponse.json();
      expect(created.catalog.applied).toMatchObject({
        origin: "bundled",
        providerId: "notion",
        revision: provider.revision,
        digest: provider.digest,
        setupId: "internal-rest",
        account: input.account,
        resource: input.resource,
      });
      const guideResponse = await fetch(
        `${installation.url}/api/management/v1/catalog/guidance`,
        {
          method: "POST",
          headers: app.headers,
          body: JSON.stringify({ id: created.id }),
        },
      );
      expect(guideResponse.status).toBe(200);
      const guide = await guideResponse.json();
      expect(guide).toMatchObject({
        mode: "applied-connection",
        origin: installation.url,
        callback: null,
        provenance: {
          origin: "bundled",
          revision: provider.revision,
          digest: provider.digest,
        },
      });
      expect(guide.prompt).toContain("Workspace Owner");
      expect(guide.prompt).toContain("Read content");
      expect(guide.prompt).toContain("future children");
      expect(guide.prompt).toContain("H2 #37");
      expect(guide.prompt).toContain("catalog create-preview --input-stdin");
      expect(guide.prompt).not.toContain(input.secret);
      expect(guide.prompt).not.toContain(input.account);
      expect(guide.prompt).not.toContain(input.resource);
      connections.push(created);
    }
    expect(connections[0].id).not.toBe(connections[1].id);
    expect(JSON.stringify(connections)).not.toContain("token-canary");
  } finally {
    await app.server.stop();
  }
});
