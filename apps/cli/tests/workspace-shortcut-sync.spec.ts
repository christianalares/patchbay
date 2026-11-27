import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { shortcutClient } from "./connection-shortcut-client.js";
import { filesystemShortcutClient } from "./connection-shortcut-files.js";
import { rpc } from "./connection-shortcut-fixture.js";
import { friend, operator } from "./github-fixture.js";
import { expect, test } from "./installation.js";
import {
  delegate,
  personalClient,
  personalInstallation,
  workspaceConnectionSettings,
} from "./personal-mcp-fixture.js";

const syncPrompt = "sync Patchbay skills";
const retainedLauncher = process.env.PATCHBAY_PRE_WORKSPACE_SHORTCUTS_LAUNCHER;

function workspaceShortcutClient(resource: string, token: string) {
  return shortcutClient(resource, token, {
    server: { key: "workspace-client", resourceVerified: true },
  });
}

test("retained collaborative long names upgrade without losing Connections or grants", async ({
  installation,
  page,
}) => {
  test.skip(
    !retainedLauncher,
    "Requires the independently retained collaborative launcher.",
  );
  test.setTimeout(90_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  if (!retainedLauncher) {
    return;
  }
  const app = await personalInstallation(installation, {
    launcher: retainedLauncher,
  });
  const client = await personalClient(origin);
  try {
    await app.claim(page);
    const personal = new URL(page.url()).pathname;
    const shared = await createWorkspace(page, origin, "Retained");
    const original: {
      connectionId: string;
      name: string;
      url: string;
      shared: boolean;
    }[] = [];
    for (const workspace of [personal, shared]) {
      for (const name of [
        `${"a".repeat(55)}x`,
        `${"a".repeat(55)}y`,
        "Calendar",
      ]) {
        const saved = await app.connect(
          page,
          workspace,
          name,
          "retained-shortcut-fixture",
        );
        if (workspace === shared) {
          await grant(
            page,
            `${origin}${workspace}/connections/${saved.connectionId}`,
            operator.email,
          );
        }
        original.push({
          connectionId: saved.connectionId,
          name,
          url: saved.url,
          shared: workspace === shared,
        });
      }
    }
    const { access_token: token } = await delegate(page, client, resource);
    await app.restart();
    const harness = workspaceShortcutClient(resource, token);
    const protocol = await harness.bootstrap(syncPrompt);
    const pausedCatalog = await protocol.catalog();
    expect(
      pausedCatalog.entries.map(({ connectionId }) => connectionId).sort(),
    ).toEqual(
      original
        .filter((entry) => !entry.shared)
        .map(({ connectionId }) => connectionId)
        .sort(),
    );
    for (const entry of original.filter(({ shared }) => shared)) {
      const details = await page.request.get(entry.url);
      const saved = await details.json();
      expect(saved).toMatchObject({ id: entry.connectionId, paused: true });
      const repair = await page.request.patch(entry.url, {
        headers: { Origin: origin, "X-Patchbay-Request": "1" },
        data: {
          ...workspaceConnectionSettings(
            entry.name,
            "retained-shortcut-fixture",
          ),
          revision: saved.revision,
        },
      });
      expect(repair.status(), await repair.text()).toBe(200);
    }
    const catalog = await protocol.catalog();
    expect(
      catalog.entries.map(({ connectionId, connectionName }) => ({
        connectionId,
        name: connectionName,
      })),
    ).toEqual(
      expect.arrayContaining(
        original.map(({ connectionId, name }) => ({ connectionId, name })),
      ),
    );
    expect(new Set(catalog.entries.map(({ name }) => name)).size).toBe(6);
    expect(catalog.entries).toContainEqual(
      expect.objectContaining({ name: "pbc-personal-calendar" }),
    );
    const entry = catalog.entries.find(
      ({ connectionId }) => connectionId === original[3]?.connectionId,
    );
    if (!entry) {
      throw new Error("Expected the retained Shared Connection.");
    }
    const bytes = await protocol.bundle(catalog, entry);
    await harness.use(bytes, {
      query: "search",
      arguments: { query: "retained" },
    });
    expect(
      app.upstream.calls.filter(({ method }) => method === "tools/call"),
    ).toEqual([
      expect.objectContaining({
        authorization: "Bearer retained-shortcut-fixture",
      }),
    ]);
    await app.restart();
    expect(await protocol.catalog()).toEqual(catalog);
  } finally {
    await client.close();
    await app.close();
  }
});

function awaitPrefixResponse(page: Page) {
  return page.waitForResponse((response) => {
    return (
      response.request().method() === "POST" &&
      response.url().includes("/_serverFn/")
    );
  });
}

test("Workspace exclusion reconciles one authorization without erasing an unavailable sibling", async ({
  installation,
  page,
}) => {
  test.setTimeout(90_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const app = await personalInstallation(installation);
  const laptop = await personalClient(origin, "Shortcut Laptop");
  const tablet = await personalClient(origin, "Shortcut Tablet");
  try {
    await app.claim(page);
    const studio = await createWorkspace(page, origin, "Studio");
    const studioNotes = await app.connect(
      page,
      studio,
      "Notes",
      "studio-workspace-fixture",
    );
    await grant(
      page,
      `${origin}${studio}/connections/${studioNotes.connectionId}`,
      operator.email,
    );
    const archive = await createWorkspace(page, origin, "Archive");
    const records = await app.connect(
      page,
      archive,
      "Records",
      "archive-workspace-fixture",
    );
    await grant(
      page,
      `${origin}${archive}/connections/${records.connectionId}`,
      operator.email,
    );

    const laptopToken = (await delegate(page, laptop, resource)).access_token;
    const tabletToken = (await delegate(page, tablet, resource)).access_token;
    await page.goto(origin + studio);
    await page.getByRole("link", { name: "Clients", exact: true }).click();

    async function changeWorkspace(
      label: string,
      workspace: string,
      enabled: boolean,
    ) {
      const row = page.getByRole("row").filter({ hasText: label });
      const access = row.getByRole("button", { name: "Workspace access" });
      if ((await access.getAttribute("aria-expanded")) !== "true") {
        await access.click();
      }
      const toggle = row.getByRole("checkbox", {
        name: `${workspace} (Shared)`,
        exact: true,
      });
      await expect(toggle).toBeChecked({ checked: !enabled });
      await toggle.click();
      await expect(toggle).toBeChecked({ checked: enabled });
      await expect(toggle).toBeEnabled();
    }

    await changeWorkspace("Shortcut Laptop", "Archive", false);
    await changeWorkspace("Shortcut Tablet", "Studio", false);
    let tabletAvailable = true;
    const laptopSource = shortcutClient(resource, laptopToken, {
      server: { key: "laptop", resourceVerified: true },
    });
    const tabletSource = shortcutClient(resource, tabletToken, {
      server: { key: "tablet", resourceVerified: true },
      transport: (...args) =>
        tabletAvailable
          ? rpc(...args)
          : Promise.resolve({ status: 401, body: {} }),
    });
    const laptopProtocol = await laptopSource.bootstrap(syncPrompt);
    const tabletProtocol = await tabletSource.bootstrap(syncPrompt);
    const laptopCatalog = await laptopProtocol.catalog();
    const tabletCatalog = await tabletProtocol.catalog();
    expect(laptopCatalog.entries).toEqual([
      expect.objectContaining({ connectionId: studioNotes.connectionId }),
    ]);
    expect(tabletCatalog.entries).toEqual([
      expect.objectContaining({ connectionId: records.connectionId }),
    ]);
    expect(laptopCatalog).toHaveProperty("scopeId");
    expect(tabletCatalog).toHaveProperty("scopeId");
    if (!("scopeId" in laptopCatalog) || !("scopeId" in tabletCatalog)) {
      throw new Error("Expected both human Client Authorization scopes.");
    }
    expect(laptopCatalog.scopeId).not.toBe(tabletCatalog.scopeId);
    const [oldEntry] = laptopCatalog.entries;
    if (!oldEntry) {
      throw new Error("Expected a granted Studio shortcut.");
    }
    const savedBytes = await laptopProtocol.bundle(laptopCatalog, oldEntry);

    const home = join(installation.directory, "client-workspace-sources");
    await mkdir(home);
    const directory = join(home, "skills");
    const sync = filesystemShortcutClient(
      home,
      {
        clients: [laptopSource, tabletSource],
        inventory: {
          complete: true,
          urls: [resource],
          sources: ["laptop", "tablet"],
        },
      },
      { setup: "client-workspaces", directory, symlinkDirectories: [] },
    );
    expect((await sync(syncPrompt)).installed.sort()).toEqual([
      "pbc-archive-records",
      "pbc-studio-notes",
    ]);

    tabletAvailable = false;
    await changeWorkspace("Shortcut Laptop", "Studio", false);
    expect(await laptopProtocol.catalog()).toEqual({
      ...laptopCatalog,
      entries: [],
    });
    await expect(
      laptopProtocol.bundle(laptopCatalog, oldEntry),
    ).rejects.toMatchObject({ code: "TOOL_UNAVAILABLE" });
    expect(await sync(syncPrompt)).toMatchObject({
      removed: ["pbc-studio-notes"],
      unavailable: [{ endpoint: "harness:tablet" }],
    });
    const studioPath = join(directory, "pbc-studio-notes", "SKILL.md");
    await expect(readFile(studioPath, "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
    const manifest = JSON.parse(
      await readFile(join(directory, ".patchbay-shortcuts.json"), "utf8"),
    );
    expect(manifest.endpoints["harness:tablet"]).toEqual(tabletCatalog);
    expect(
      await readFile(
        join(directory, "pbc-archive-records", "SKILL.md"),
        "utf8",
      ),
    ).toContain("name: pbc-archive-records");

    await changeWorkspace("Shortcut Laptop", "Studio", true);
    expect(await laptopProtocol.catalog()).toEqual(laptopCatalog);
    expect(await laptopProtocol.bundle(laptopCatalog, oldEntry)).toBe(
      savedBytes,
    );
    expect((await sync(syncPrompt)).installed).toEqual(["pbc-studio-notes"]);
    expect(await readFile(studioPath, "utf8")).toBe(savedBytes);
    expect(app.upstream.calls).toEqual([]);
    expect(laptop.callbacks).toHaveLength(1);
    expect(tablet.callbacks).toHaveLength(1);
  } finally {
    await tablet.close();
    await laptop.close();
    await app.close();
  }
});

test("bearer expiry during catalog rendering cannot publish a complete snapshot", async ({
  installation,
  page,
}) => {
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const preload = fileURLToPath(
    new URL("./fixtures/shortcut-catalog-clock.mjs", import.meta.url),
  );
  const issuedAt = Math.floor(Date.now() / 1000) * 1000;
  await writeFile(
    join(installation.directory, "shortcut-catalog-issued-at"),
    String(issuedAt),
  );
  const app = await personalInstallation(installation, { preload });
  const client = await personalClient(origin);
  try {
    await app.claim(page);
    const workspace = new URL(page.url()).pathname;
    await app.connect(
      page,
      workspace,
      "Catalog Expiry Probe",
      "expiry-fixture",
    );
    const { access_token: token, expires_in: lifetime } = await delegate(
      page,
      client,
      resource,
    );
    const protocol = await workspaceShortcutClient(resource, token).bootstrap(
      syncPrompt,
    );
    expect(lifetime).toBeGreaterThan(0);
    await writeFile(
      join(installation.directory, "shortcut-catalog-clock"),
      String(issuedAt + lifetime * 1000),
    );
    await expect(protocol.catalog()).rejects.toMatchObject({
      code: "TOOL_UNAVAILABLE",
    });
    expect(app.upstream.calls).toEqual([]);
  } finally {
    await client.close();
    await app.close();
  }
});

test("human sources at the same resource retain independent catalogs and collapse proven aliases", async ({
  installation,
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const app = await personalInstallation(installation);
  const first = await personalClient(origin);
  const second = await personalClient(origin, "Friend shortcut source");
  const otherContext = await browser.newContext();
  try {
    await app.claim(page);
    const firstWorkspace = new URL(page.url()).pathname;
    const firstConnection = await app.connect(
      page,
      firstWorkspace,
      "Calendar",
      "owner-scope-fixture",
    );
    const ownerToken = (await delegate(page, first, resource)).access_token;
    const other = await otherContext.newPage();
    app.github.select(friend);
    await app.github.intercept(otherContext);
    const friendToken = (await delegate(other, second, resource, true))
      .access_token;
    await other.goto(`${origin}/workspaces`);
    await expect(
      other.getByRole("heading", { name: "Personal Workspace" }),
    ).toBeVisible();
    const secondWorkspace = new URL(other.url()).pathname;
    await app.connect(
      other,
      secondWorkspace,
      "Journal",
      "friend-scope-fixture",
    );

    let secondSourceAvailable = true;
    let ownerSourceAvailable = true;
    let ownerAliasAvailable = true;
    const owner = shortcutClient(resource, ownerToken, {
      server: { key: "owner", resourceVerified: true },
      transport: (...args) =>
        ownerSourceAvailable
          ? rpc(...args)
          : Promise.resolve({ status: 401, body: {} }),
    });
    const ownerAlias = shortcutClient(resource, ownerToken, {
      server: { key: "owner-alias", resourceVerified: true },
      transport: (...args) =>
        ownerAliasAvailable
          ? rpc(...args)
          : Promise.resolve({ status: 401, body: {} }),
    });
    const friendSource = shortcutClient(resource, friendToken, {
      server: { key: "friend", resourceVerified: true },
      transport: (...args) =>
        secondSourceAvailable
          ? rpc(...args)
          : Promise.resolve({ status: 401, body: {} }),
    });
    const home = join(installation.directory, "same-resource-sources");
    await mkdir(home);
    const directory = join(home, "skills");
    const sync = filesystemShortcutClient(
      home,
      {
        clients: [owner, ownerAlias, friendSource],
        inventory: {
          complete: true,
          urls: [resource],
          sources: ["owner", "owner-alias", "friend"],
        },
      },
      { setup: "same-resource", directory, symlinkDirectories: [] },
    );
    expect((await sync(syncPrompt)).installed.sort()).toEqual([
      "pbc-personal-calendar",
      "pbc-personal-journal",
    ]);
    const manifestPath = join(directory, ".patchbay-shortcuts.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const ownerScope = manifest.endpoints["harness:owner"].scopeId;
    expect(ownerScope).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(manifest.endpoints["harness:owner-alias"].scopeId).toBe(ownerScope);
    expect(manifest.endpoints["harness:friend"].scopeId).not.toBe(ownerScope);
    expect(JSON.stringify(manifest)).not.toContain(ownerToken);
    expect(JSON.stringify(manifest)).not.toContain(friendToken);

    const retired = await page.request.delete(firstConnection.url, {
      headers: app.headers,
      data: { revision: firstConnection.revision },
    });
    expect(retired.ok(), await retired.text()).toBe(true);
    ownerAliasAvailable = false;
    secondSourceAvailable = false;
    const partial = await sync(syncPrompt);
    expect(partial.removed).toEqual(["pbc-personal-calendar"]);
    expect(partial.unavailable.map(({ endpoint }) => endpoint).sort()).toEqual([
      "harness:friend",
      "harness:owner-alias",
    ]);
    await expect(
      readFile(join(directory, "pbc-personal-calendar", "SKILL.md")),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(
      await readFile(
        join(directory, "pbc-personal-journal", "SKILL.md"),
        "utf8",
      ),
    ).toContain("name: pbc-personal-journal");
    const next = JSON.parse(await readFile(manifestPath, "utf8"));
    expect(next.endpoints["harness:owner"].scopeId).toBe(ownerScope);
    expect(next.endpoints["harness:owner-alias"].entries).toEqual([]);
    expect(next.endpoints["harness:friend"]).toEqual(
      manifest.endpoints["harness:friend"],
    );

    ownerSourceAvailable = false;
    secondSourceAvailable = true;
    expect((await sync(syncPrompt)).installed).toEqual([]);
    await expect(
      readFile(join(directory, "pbc-personal-calendar", "SKILL.md")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await otherContext.close();
    await second.close();
    await first.close();
    await app.close();
  }
});

test("a stale prefix draft survives refetch and cannot overwrite a newer save", async ({
  installation,
  page,
  context,
}) => {
  test.setTimeout(60_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const app = await personalInstallation(installation);
  const client = await personalClient(origin);
  try {
    await app.claim(page);
    const studio = await createWorkspace(page, origin, "Workshop");
    const saved = await app.connect(page, studio, "Z", "prefix-race-fixture");
    await grant(
      page,
      `${origin}${studio}/connections/${saved.connectionId}`,
      operator.email,
    );
    const { access_token: token } = await delegate(page, client, resource);
    const second = await context.newPage();
    await page.goto(origin + studio);
    await second.goto(origin + studio);

    const prefix = page.getByLabel("Shortcut Prefix", { exact: true });
    await prefix.fill("local-draft");
    const latest = "x".repeat(41);
    await second.getByLabel("Shortcut Prefix", { exact: true }).fill(latest);
    const secondSave = awaitPrefixResponse(second);
    await second
      .getByRole("button", { name: "Save Shortcut Prefix", exact: true })
      .click();
    expect((await secondSave).ok()).toBe(true);

    // Saving a display name refreshes the route in the first tab.
    await page.getByLabel("Workspace name").fill("Renamed Workshop");
    await page.getByRole("button", { name: "Save Workspace name" }).click();
    await expect(
      page.getByRole("heading", { name: "Renamed Workshop", exact: true }),
    ).toBeVisible();
    await expect(prefix).toHaveValue("local-draft");
    await page
      .getByRole("button", { name: "Save Shortcut Prefix", exact: true })
      .click();
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "The saved Shortcut Prefix changed" }),
    ).toBeVisible();
    await expect(prefix).toHaveValue("local-draft");
    const protocol = await workspaceShortcutClient(resource, token).bootstrap(
      syncPrompt,
    );
    expect((await protocol.catalog()).entries).toEqual([
      expect.objectContaining({
        connectionId: saved.connectionId,
        name: `pbc-${latest}-z`,
      }),
    ]);
  } finally {
    await client.close();
    await app.close();
  }
});

async function createWorkspace(
  page: Page,
  origin: string,
  name: string,
  prefix?: string,
) {
  await page.goto(`${origin}/workspaces/new`);
  await page.getByLabel("Workspace name").fill(name);
  if (prefix) {
    await page.getByLabel("Shortcut Prefix", { exact: true }).fill(prefix);
  }
  await page.getByRole("button", { name: "Create Shared Workspace" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  return new URL(page.url()).pathname;
}

async function grant(page: Page, details: string, email: string) {
  await page.goto(`${details}/access`);
  const row = page.getByRole("row").filter({ hasText: email });
  await row.getByRole("button", { name: "Edit grant" }).click();
  await page.getByRole("radio", { name: "All tools", exact: true }).check();
  await page.getByRole("button", { name: "Save grant" }).click();
  await expect(row.getByText("All tools", { exact: true })).toBeVisible();
  return row;
}

test("Workspace shortcuts sync portable names and invoke the granted Connection after a prefix edit", async ({
  installation,
  page,
}) => {
  test.setTimeout(90_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const app = await personalInstallation(installation);
  const client = await personalClient(origin);
  try {
    await app.claim(page);
    const personal = new URL(page.url()).pathname;
    const own = await app.connect(
      page,
      personal,
      "Cloudflare",
      "personal-fixture",
    );
    const studio = await createWorkspace(page, origin, "Grant Studio");
    const shared = await app.connect(
      page,
      studio,
      "Cloudflare",
      "studio-fixture",
    );
    const grantSpace = await createWorkspace(page, origin, "Grant");
    const duplicate = await page.request.post(
      `${origin}/api${grantSpace}/connections`,
      {
        headers: app.headers,
        data: workspaceConnectionSettings(
          "Studio Cloudflare",
          "duplicate-fixture",
        ),
      },
    );
    expect(duplicate.status()).toBe(409);
    expect(await duplicate.text()).toContain("pbc-grant-studio-cloudflare");
    const runbooks = await app.connect(
      page,
      studio,
      "Runbooks",
      "runbooks-fixture",
    );
    const west = await createWorkspace(page, origin, "West");
    const collision = await app.connect(
      page,
      west,
      "Cloudflare",
      "west-fixture",
    );
    const details = `${origin}${studio}/connections/${shared.connectionId}`;
    await grant(page, details, operator.email);
    await grant(
      page,
      `${origin}${studio}/connections/${runbooks.connectionId}`,
      operator.email,
    );
    const { access_token: token } = await delegate(page, client, resource);

    await page.goto(origin + studio);
    await expect(
      page.getByLabel("Shortcut Prefix", { exact: true }),
    ).toHaveValue("grant-studio");
    const harness = workspaceShortcutClient(resource, token);
    const protocol = await harness.bootstrap(syncPrompt);
    const home = join(installation.directory, "shortcut-home");
    await mkdir(home);
    const directory = join(home, "skills");
    const sync = filesystemShortcutClient(home, harness, {
      setup: "human-fixture",
      directory,
      symlinkDirectories: [],
    });
    const before = await protocol.catalog();
    expect(before.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          connectionId: own.connectionId,
          name: "pbc-personal-cloudflare",
        }),
        expect.objectContaining({
          connectionId: shared.connectionId,
          name: "pbc-grant-studio-cloudflare",
        }),
      ]),
    );
    expect(before.entries).toHaveLength(3);
    expect(JSON.stringify(before)).not.toContain(collision.connectionId);
    expect(app.upstream.calls).toEqual([]);
    expect((await sync(syncPrompt)).installed.sort()).toEqual([
      "pbc-grant-studio-cloudflare",
      "pbc-grant-studio-runbooks",
      "pbc-personal-cloudflare",
    ]);
    const oldPath = join(directory, "pbc-grant-studio-cloudflare", "SKILL.md");
    const oldBytes = await readFile(oldPath, "utf8");
    expect(oldBytes).toContain(
      `Patchbay installation ID: \`${before.installationId}\``,
    );
    expect(oldBytes).toContain(`Connection ID: \`${shared.connectionId}\``);

    await page.getByLabel("Workspace name").fill("Renamed Studio");
    await page.getByRole("button", { name: "Save Workspace name" }).click();
    await expect(
      page.getByRole("heading", { name: "Renamed Studio", exact: true }),
    ).toBeVisible();
    expect(await protocol.catalog()).toEqual(before);
    expect((await sync(syncPrompt)).updated).toEqual([]);

    const prefix = page.getByLabel("Shortcut Prefix", { exact: true });
    const save = page.getByRole("button", {
      name: "Save Shortcut Prefix",
      exact: true,
    });
    await prefix.fill("west");
    await save.click();
    await expect(page.getByText(/pbc-west-cloudflare/)).toBeVisible();
    expect(await protocol.catalog()).toEqual(before);
    expect(await readFile(oldPath, "utf8")).toBe(oldBytes);

    const editPath = join(directory, "pbc-grant-studio-runbooks", "SKILL.md");
    const editedBytes = `${await readFile(editPath, "utf8")}\nLocal edit for this account.\n`;
    await writeFile(editPath, editedBytes);
    await prefix.fill("studio");
    const prefixSave = awaitPrefixResponse(page);
    await save.click();
    const prefixResponse = await prefixSave;
    expect(prefixResponse.ok()).toBe(true);
    const renamed = await protocol.catalog();
    expect(renamed.installationId).toBe(before.installationId);
    expect(renamed.entries).toContainEqual(
      expect.objectContaining({
        connectionId: shared.connectionId,
        name: "pbc-studio-cloudflare",
      }),
    );
    const edited = await sync(syncPrompt);
    expect(edited.updated).toEqual(["pbc-studio-cloudflare"]);
    expect(edited.conflicts).toContainEqual(
      expect.stringContaining("pbc-grant-studio-runbooks"),
    );
    expect(await readFile(editPath, "utf8")).toBe(editedBytes);
    await expect(readFile(oldPath, "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
    const bundle = renamed.entries.find(
      ({ connectionId }) => connectionId === shared.connectionId,
    );
    if (!bundle) {
      throw new Error("Expected the renamed shortcut in the current catalog.");
    }
    const generated = await readFile(
      join(directory, bundle.name, "SKILL.md"),
      "utf8",
    );
    expect(generated).toContain("name: pbc-studio-cloudflare");
    expect(generated).toContain(`Connection ID: \`${shared.connectionId}\``);
    await harness.use(generated, {
      query: "search",
      arguments: { query: "account" },
    });
    expect(
      app.upstream.calls.filter(({ method }) => method === "tools/call"),
    ).toEqual([
      expect.objectContaining({
        authorization: "Bearer studio-fixture",
        arguments: { query: "account" },
      }),
    ]);

    await grant(
      page,
      `${origin}${west}/connections/${collision.connectionId}`,
      operator.email,
    );
    expect((await sync(syncPrompt)).installed).toEqual(["pbc-west-cloudflare"]);

    const row = await grant(page, details, operator.email);
    await row.getByRole("button", { name: "Edit grant" }).click();
    await page.getByRole("button", { name: "Remove grant" }).click();
    await expect(row.getByText("No grant", { exact: true })).toBeVisible();
    expect(
      (await protocol.catalog()).entries.map(
        ({ connectionId }) => connectionId,
      ),
    ).toEqual(
      expect.arrayContaining([
        own.connectionId,
        runbooks.connectionId,
        collision.connectionId,
      ]),
    );
    expect((await protocol.catalog()).entries).toHaveLength(3);
    await expect(protocol.bundle(renamed, bundle)).rejects.toMatchObject({
      code: "TOOL_UNAVAILABLE",
    });
  } finally {
    await client.close();
    await app.close();
  }
});

test("Shortcut Prefix management follows Shared roles and human catalogs keep Personal Connections private", async ({
  installation,
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { url: origin } = installation;
  const resource = `${origin}/mcp`;
  const app = await personalInstallation(installation);
  const ownerClient = await personalClient(origin);
  const friendClient = await personalClient(origin, "Admin shortcut client");
  const adminContext = await browser.newContext();
  const memberContext = await browser.newContext();
  const guest = { id: 789, login: "guest", email: "guest@example.test" };
  try {
    await app.claim(page);
    const ownerWorkspace = new URL(page.url()).pathname;
    const own = await app.connect(
      page,
      ownerWorkspace,
      "Cloudflare",
      "hidden-owner-credential",
    );
    const studio = await createWorkspace(page, origin, "Operations", "ops");
    const shared = await app.connect(
      page,
      studio,
      "Cloudflare",
      "shared-credential",
    );
    await app.connect(
      page,
      studio,
      "Private infrastructure runbooks",
      "runbooks-credential",
    );
    const ownerToken = await delegate(page, ownerClient, resource);
    const ownerProtocol = await workspaceShortcutClient(
      resource,
      ownerToken.access_token,
    ).bootstrap(syncPrompt);
    const ownerCatalog = await ownerProtocol.catalog();
    const privateEntry = ownerCatalog.entries[0];
    expect(privateEntry).toMatchObject({
      connectionId: own.connectionId,
      name: "pbc-personal-cloudflare",
    });
    if (!privateEntry) {
      throw new Error("Expected the Owner's Personal Connection.");
    }

    async function invite(invitee: Page, account: typeof friend, role: string) {
      await page.goto(origin + studio);
      await page.getByRole("link", { name: "Invite member" }).click();
      await page.getByLabel("Recipient email").fill(account.email);
      await page.getByRole("radio", { name: role, exact: true }).check();
      await page.getByRole("button", { name: "Create invitation" }).click();
      const link = page.getByRole("textbox", { name: "Invitation link" });
      await expect(link).toHaveValue(/\/invitations\/[0-9a-f-]{36}$/);
      app.github.select(account);
      await app.github.intercept(invitee.context());
      await invitee.goto(await link.inputValue());
      await invitee
        .getByRole("button", { name: "Continue with GitHub" })
        .click();
      await invitee.getByRole("button", { name: "Accept invitation" }).click();
      await expect(invitee).toHaveURL(origin + studio);
    }

    const admin = await adminContext.newPage();
    await invite(admin, friend, "Workspace Admin");
    const member = await memberContext.newPage();
    await invite(member, guest, "Workspace Member");
    await expect(
      member.getByLabel("Shortcut Prefix", { exact: true }),
    ).toHaveCount(0);
    const { access_token: token } = await delegate(
      admin,
      friendClient,
      resource,
    );
    await admin.goto(`${origin}/workspaces`);
    await expect(
      admin.getByRole("heading", { name: "Personal Workspace" }),
    ).toBeVisible();
    const adminPersonal = new URL(admin.url()).pathname;
    const privateFriend = await app.connect(
      admin,
      adminPersonal,
      "Cloudflare",
      "friend-credential",
    );
    const protocol = await workspaceShortcutClient(resource, token).bootstrap(
      syncPrompt,
    );
    const before = await protocol.catalog();
    expect(before.entries).toEqual([
      expect.objectContaining({
        connectionId: privateFriend.connectionId,
        name: "pbc-personal-cloudflare",
      }),
    ]);
    await expect(
      protocol.bundle(ownerCatalog, privateEntry),
    ).rejects.toMatchObject({ code: "TOOL_UNAVAILABLE" });

    await admin.goto(origin + studio);
    const prefix = admin.getByLabel("Shortcut Prefix", { exact: true });
    const save = admin.getByRole("button", {
      name: "Save Shortcut Prefix",
      exact: true,
    });
    await expect(prefix).toHaveValue("ops");
    const tooLong = "a".repeat(40);
    await prefix.fill(tooLong);
    await save.click();
    await expect(
      admin.getByText(
        `The shortcut "pbc-${tooLong}-private-infrastructure-runbooks" must use a portable name of at most 64 characters.`,
        { exact: false },
      ),
    ).toBeVisible();
    await expect(prefix).toHaveValue(tooLong);

    await prefix.fill("team");
    const prefixSave = awaitPrefixResponse(admin);
    await save.click();
    const prefixResponse = await prefixSave;
    expect(prefixResponse.ok()).toBe(true);
    const submitted = prefixResponse.request();
    const headers = {
      ...app.headers,
      "Content-Type": submitted.headers()["content-type"] ?? "application/json",
    };
    const body = submitted.postData() ?? "";
    const forbidden = await member.request.post(submitted.url(), {
      headers,
      data: body,
    });
    expect(await forbidden.text()).toContain("FORBIDDEN");
    const invalidPersonal = await admin.request.post(submitted.url(), {
      headers,
      data: body.replace(
        studio.split("/").at(-1) ?? studio,
        adminPersonal.split("/").at(-1) ?? adminPersonal,
      ),
    });
    expect(await invalidPersonal.text()).toContain("WORKSPACE_UNAVAILABLE");

    const detail = `${origin}${studio}/connections/${shared.connectionId}`;
    await admin.goto(`${detail}/access`);
    const row = admin.getByRole("row").filter({ hasText: friend.email });
    await row.getByRole("button", { name: "Edit grant" }).click();
    await admin
      .getByRole("radio", { name: "Selected tools", exact: true })
      .check();
    await admin.getByRole("button", { name: "Save grant" }).click();
    await expect(
      row.getByText("Selected tools", { exact: true }),
    ).toBeVisible();

    const catalog = await protocol.catalog();
    expect(catalog.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          connectionId: shared.connectionId,
          name: "pbc-team-cloudflare",
        }),
        expect.objectContaining({
          connectionId: privateFriend.connectionId,
          name: "pbc-personal-cloudflare",
        }),
      ]),
    );
    expect(catalog.entries).toHaveLength(2);
    expect(await ownerProtocol.catalog()).toEqual(ownerCatalog);
    const sharedEntry = catalog.entries.find(
      ({ connectionId }) => connectionId === shared.connectionId,
    );
    if (!sharedEntry) {
      throw new Error("Expected the Admin's granted Shared Connection.");
    }
    const bytes = await protocol.bundle(catalog, sharedEntry);
    expect(bytes).not.toContain("shared-credential");
    expect(app.upstream.calls).toEqual([]);
    await app.restart();
    expect(await protocol.catalog()).toEqual(catalog);
  } finally {
    await memberContext.close();
    await adminContext.close();
    await friendClient.close();
    await ownerClient.close();
    await app.close();
  }
});
