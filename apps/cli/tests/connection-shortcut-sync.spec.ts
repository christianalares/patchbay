import {
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rmdir,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { shortcutClient } from "./connection-shortcut-client.js";
import { filesystemShortcutClient } from "./connection-shortcut-files.js";
import {
  changeGrant,
  connectionSettings,
  ownerApi,
  ownerAuthorization,
  readOwnerConnection,
  rpc,
} from "./connection-shortcut-fixture.js";
import { controlledClient } from "./consumer-client.js";
import { consumerInstallation } from "./consumer-installation.js";
import { expect, test as installationTest } from "./installation.js";
import { upstreamFixture } from "./upstream.js";

type Journey = Awaited<ReturnType<typeof createJourney>>;

async function createJourney(
  installation: Parameters<typeof consumerInstallation>[0],
) {
  const app = await consumerInstallation(installation);
  const group = await app.group("Work");
  const owner = ownerApi(app);
  const upstream = await upstreamFixture();
  const client = await controlledClient(installation.url);
  return { app, group, owner, upstream, client };
}

const test = installationTest.extend<{ journey: Journey }>({
  journey: async ({ installation }, use) => {
    const journey = await createJourney(installation);
    try {
      await use(journey);
    } finally {
      await journey.client.close();
      await journey.upstream.close();
    }
  },
});

const syncPrompt = "sync Patchbay skills";
const setup = "fixture-personal";

async function clientHome(installation: Parameters<typeof createJourney>[0]) {
  const home = join(installation.directory, "home");
  await mkdir(home);
  return {
    home,
    settings: join(home, ".config/patchbay/settings.md"),
    directory: join(home, "dev/ai-skills"),
    links: join(home, ".claude/skills"),
  };
}

async function connection(journey: Journey, name: string) {
  const settings = {
    ...connectionSettings(name, journey.upstream.endpoint),
    credential: { type: "bearer", secret: `fixture-credential-for-${name}` },
  };
  const created = await journey.owner("connections", "POST", settings);
  const { id, revision } = readOwnerConnection(created);
  await changeGrant(journey.owner, journey.group.id, id, "all");
  return { id, revision, settings };
}

test("a sync prompt installs advertised bytes and the generated skill invokes the intended Connection", async ({
  installation,
  journey,
  page,
}) => {
  const { client, group } = journey;
  const token = await client.enroll(page, group.resource, group.password);
  const work = await connection(journey, "Notion Work");
  await connection(journey, "Cloudflare Acme");
  const harness = shortcutClient(group.resource, token.access_token);
  const local = await clientHome(installation);
  const sync = filesystemShortcutClient(local.home, harness, {
    setup,
    directory: "~/dev/ai-skills",
    symlinkDirectories: ["~/.claude/skills"],
  });

  const described = await harness.bootstrap(syncPrompt);
  expect(described).toMatchObject({
    settingsPath: "~/.config/patchbay/settings.md",
    manifestName: ".patchbay-shortcuts.json",
    journalName: ".patchbay-shortcuts.pending.json",
  });
  const catalog = await described.catalog();
  expect(catalog.entries).toHaveLength(2);
  const entry = catalog.entries.find((entry) => entry.connectionId === work.id);
  if (!entry) {
    throw new Error("The granted Connection was absent from the catalog");
  }
  const bundle = await described.bundle(catalog, entry);
  expect(bundle).toContain("name: pbc-notion-work");

  const first = await sync(syncPrompt);
  expect(first.installed.sort()).toEqual([
    "pbc-cloudflare-acme",
    "pbc-notion-work",
  ]);
  expect(first.conflicts).toEqual([]);
  const skillDir = join(local.directory, entry.name);
  const skillPath = join(skillDir, "SKILL.md");
  const installed = await readFile(skillPath, "utf8");
  expect(installed).toBe(bundle);
  expect((await lstat(skillPath)).isFile()).toBe(true);
  const skillLink = join(local.links, entry.name);
  expect((await lstat(skillLink)).isSymbolicLink()).toBe(true);
  expect(await readlink(skillLink)).toBe(skillDir);
  const settings = await readFile(local.settings, "utf8");
  const mapping = settings.match(/^---\nskills: (\{.*\})\n---\n$/)?.[1];
  expect(mapping).toBeDefined();
  expect(JSON.parse(mapping ?? "{}")).toEqual({
    version: 1,
    setup,
    directory: local.directory,
    symlinkDirectories: [local.links],
  });
  const manifestPath = join(local.directory, described.manifestName);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const manifestKey = `${catalog.installationId}/${work.id}`;
  expect(manifest).toMatchObject({
    version: 1,
    directory: local.directory,
    setup,
    endpoints: { [group.resource]: catalog },
    installed: {
      [manifestKey]: {
        name: entry.name,
        path: skillPath,
        revision: entry.revision,
        fileSha256: entry.revision.slice(7),
        links: [{ path: skillLink, target: skillDir }],
      },
    },
  });
  expect(Object.keys(manifest).sort()).toEqual(
    Object.keys(described.manifestExample).sort(),
  );
  expect(Object.keys(manifest.endpoints[group.resource]).sort()).toEqual(
    Object.keys(
      Object.values(described.manifestExample.endpoints)[0] ?? {},
    ).sort(),
  );
  expect(Object.keys(manifest.installed[manifestKey]).sort()).toEqual(
    Object.keys(
      Object.values(described.manifestExample.installed)[0] ?? {},
    ).sort(),
  );

  const before = await snapshot(local.home);
  const repeat = await sync(syncPrompt);
  expect(repeat).toMatchObject({
    installed: [],
    updated: [],
    removed: [],
    conflicts: [],
    unavailable: [],
  });
  expect(await snapshot(local.home)).toEqual(before);

  const selection = {
    group: "Work",
    query: "search",
    arguments: { query: "fixture note" },
  };
  const invoked = await harness.use(installed, selection);
  expect(invoked.content).toEqual([
    { type: "text", text: "Selected account result" },
  ]);
  expect(
    journey.upstream.calls.filter((call) => call.method === "tools/call"),
  ).toEqual([
    expect.objectContaining({
      authorization: `Bearer ${work.settings.credential.secret}`,
      arguments: selection.arguments,
    }),
  ]);

  await expect(
    harness.use(installed, { ...selection, group: "Personal" }),
  ).rejects.toThrow("No confirmed endpoint");
  expect(journey.upstream.sideEffects()).toBe(1);

  journey.upstream.controls.callMode = "reset";
  await expect(harness.use(installed, selection)).rejects.toMatchObject({
    mayHaveExecuted: true,
  });
  expect(journey.upstream.sideEffects()).toBe(2);
  expect(await snapshot(local.home)).toEqual(before);

  await changeGrant(journey.owner, group.id, work.id);
  const staleShortcut = await readFile(skillPath, "utf8");
  await expect(harness.use(staleShortcut, selection)).rejects.toThrow(
    "No confirmed endpoint",
  );
  expect(journey.upstream.sideEffects()).toBe(2);
  expect(await snapshot(local.home)).toEqual(before);
});

async function snapshot(root: string) {
  async function inspect(path: string): Promise<unknown> {
    const info = await lstat(path, { bigint: true });
    const timestamps = [info.mtimeNs, info.ctimeNs];
    if (info.isSymbolicLink()) {
      const target = await readlink(path);
      return { timestamps, target };
    }
    if (info.isFile()) {
      const content = await readFile(path, "utf8");
      return { timestamps, content };
    }
    const names = await readdir(path);
    const children = await Promise.all(
      names.sort().map(async (name) => {
        const child = await inspect(join(path, name));
        return { name, child };
      }),
    );
    return { timestamps, children };
  }
  return inspect(root);
}

test("configured group catalogs share one shortcut and verified removal drops only the last contribution", async ({
  installation,
  journey,
  page,
}) => {
  const { app, client, group: work, owner } = journey;
  const personal = await app.group("Personal");
  const shared = await connection(journey, "Notion Work");
  await connection(journey, "Cloudflare Acme");
  const personalOnly = await connection(journey, "Cloudflare Personal");
  await changeGrant(owner, work.id, personalOnly.id);
  await changeGrant(owner, personal.id, shared.id, "all");
  await changeGrant(owner, personal.id, personalOnly.id, "all");
  const workToken = await client.enroll(page, work.resource, work.password);
  const personalToken = await client.enroll(
    page,
    personal.resource,
    personal.password,
  );
  const workClient = shortcutClient(work.resource, workToken.access_token);
  const personalClient = shortcutClient(
    personal.resource,
    personalToken.access_token,
  );
  const { description } = await workClient.bootstrap(syncPrompt);
  expect(description).toContain("## Establish the endpoint inventory");
  expect(description).toContain("callable tool namespaces");
  expect(description).toContain("complete inventory verifies its removal");
  const local = await clientHome(installation);
  const choices = {
    setup,
    directory: "~/dev/ai-skills",
    symlinkDirectories: ["~/.claude/skills"],
  };
  const reconcile = (clients: (typeof workClient)[]) => {
    return filesystemShortcutClient(
      local.home,
      {
        clients,
        inventory: {
          complete: true,
          urls: clients.map(({ endpoint }) => endpoint),
        },
      },
      choices,
    )(syncPrompt);
  };

  const first = await filesystemShortcutClient(
    local.home,
    workClient,
    choices,
  )(syncPrompt);
  expect(first.installed.sort()).toEqual([
    "pbc-cloudflare-acme",
    "pbc-notion-work",
  ]);
  const sharedPath = join(local.directory, "pbc-notion-work", "SKILL.md");
  const sharedBefore = await snapshot(sharedPath);
  const added = await reconcile([workClient, personalClient]);
  expect(added).toMatchObject({
    installed: ["pbc-cloudflare-personal"],
    updated: [],
    conflicts: [],
  });
  const manifestPath = join(local.directory, ".patchbay-shortcuts.json");
  const manifestText = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(manifestText);
  expect(Object.keys(manifest.endpoints).sort()).toEqual(
    [work.resource, personal.resource].sort(),
  );
  const installationId = manifest.endpoints[work.resource].installationId;
  expect(manifest.endpoints[personal.resource].installationId).toBe(
    installationId,
  );
  expect(manifest.endpoints[work.resource].entries).toContainEqual(
    expect.objectContaining({ connectionId: shared.id }),
  );
  expect(manifest.endpoints[personal.resource].entries).toContainEqual(
    expect.objectContaining({ connectionId: shared.id }),
  );
  expect(Object.keys(manifest.installed)).toHaveLength(3);
  expect(manifest.installed[`${installationId}/${shared.id}`].path).toBe(
    sharedPath,
  );
  expect(await snapshot(sharedPath)).toEqual(sharedBefore);
  const combined = await snapshot(local.home);
  await reconcile([personalClient, workClient]);
  expect(await snapshot(local.home)).toEqual(combined);

  const removed = await reconcile([personalClient]);
  expect(removed).toMatchObject({
    removed: ["pbc-cloudflare-acme"],
    conflicts: [],
  });
  await expect(
    lstat(join(local.directory, "pbc-cloudflare-acme")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  await expect(
    lstat(join(local.links, "pbc-cloudflare-acme")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  const removedManifestText = await readFile(manifestPath, "utf8");
  const removedManifest = JSON.parse(removedManifestText);
  expect(Object.keys(removedManifest.endpoints)).toEqual([personal.resource]);
  expect(await snapshot(sharedPath)).toEqual(sharedBefore);

  expect((await reconcile([workClient, personalClient])).installed).toEqual([
    "pbc-cloudflare-acme",
  ]);
  const otherRemoved = await reconcile([workClient]);
  expect(otherRemoved.removed).toEqual(["pbc-cloudflare-personal"]);
  expect(await snapshot(sharedPath)).toEqual(sharedBefore);

  await reconcile([workClient, personalClient]);
  const renamed = await owner(`connections/${personalOnly.id}`, "PATCH", {
    ...personalOnly.settings,
    name: "Cloudflare Home",
    revision: personalOnly.revision,
  });
  expect(readOwnerConnection(renamed).id).toBe(personalOnly.id);
  const personalOnlySync = (complete: boolean) => {
    return filesystemShortcutClient(
      local.home,
      {
        clients: [personalClient],
        inventory: { complete, urls: [personal.resource] },
      },
      choices,
    );
  };
  await expect(
    personalOnlySync(true)(syncPrompt, (action, phase) => {
      if (
        phase === "file-staged" &&
        action.path.endsWith("pbc-cloudflare-home/SKILL.md")
      ) {
        throw new Error("Interrupted during verified removal run");
      }
    }),
  ).rejects.toThrow("Interrupted during verified removal run");

  const incoming = await connection(journey, "Cloudflare Extra");
  await changeGrant(owner, personal.id, incoming.id, "all");
  await expect(
    personalOnlySync(false)(syncPrompt, (action, phase) => {
      if (
        phase === "directory-claimed" &&
        action.path.endsWith("pbc-cloudflare-extra/SKILL.md")
      ) {
        throw new Error("Interrupted after recovering the rename");
      }
    }),
  ).rejects.toThrow("Interrupted after recovering the rename");
  const recoveredManifestText = await readFile(manifestPath, "utf8");
  const recovered = JSON.parse(recoveredManifestText);
  expect(recovered.endpoints[work.resource]).toEqual(
    manifest.endpoints[work.resource],
  );
  expect((await personalOnlySync(false)(syncPrompt)).installed).toEqual([
    "pbc-cloudflare-extra",
  ]);
  expect(await readlink(join(local.links, "pbc-cloudflare-acme"))).toBe(
    join(local.directory, "pbc-cloudflare-acme"),
  );
});

test("partial inventory, offline and unbound endpoints preserve contributions while a live catalog updates a shared shortcut", async ({
  installation,
  journey,
  page,
}) => {
  const { app, client, owner, group: work } = journey;
  const personal = await app.group("Personal");
  const shared = await connection(journey, "Notion Work");
  await connection(journey, "Cloudflare Acme");
  await changeGrant(owner, personal.id, shared.id, "all");
  const workToken = await client.enroll(page, work.resource, work.password);
  const personalToken = await client.enroll(
    page,
    personal.resource,
    personal.password,
  );
  let offline = false;
  let afterWorkCatalog: (() => Promise<void>) | undefined;
  const workClient = shortcutClient(work.resource, workToken.access_token, {
    transport: async (...args: Parameters<typeof rpc>) => {
      if (offline) {
        throw new Error("Fixture endpoint is offline");
      }
      return rpc(...args);
    },
    afterCatalogPage: async (complete) => {
      if (complete) {
        await afterWorkCatalog?.();
      }
    },
  });
  const personalClient = shortcutClient(
    personal.resource,
    personalToken.access_token,
  );
  const local = await clientHome(installation);
  const choices = {
    setup,
    directory: local.directory,
    symlinkDirectories: [local.links],
  };
  const reconcile = (
    clients: (typeof workClient)[],
    urls: string[],
    complete: boolean,
  ) => {
    return filesystemShortcutClient(
      local.home,
      { clients, inventory: { complete, urls } },
      choices,
    )(syncPrompt);
  };
  const urls = [work.resource, personal.resource];
  expect(
    (await reconcile([workClient, personalClient], urls, true)).installed,
  ).toHaveLength(2);
  const initial = await snapshot(local.home);

  offline = true;
  const outage = await reconcile([workClient, personalClient], urls, true);
  expect(outage.unavailable).toEqual([
    { endpoint: work.resource, detail: "Fixture endpoint is offline" },
  ]);
  expect(await snapshot(local.home)).toEqual(initial);

  const hiddenSignedOut = shortcutClient(work.resource, "expired", {
    server: { key: "work-host-entry", resourceVerified: false },
  });
  const hiddenOutage = await reconcile(
    [hiddenSignedOut, personalClient],
    [personal.resource],
    true,
  );
  expect(hiddenOutage).toMatchObject({
    removed: [],
    unverifiedRemovals: [work.resource],
    unavailable: [{ endpoint: "harness:work-host-entry" }],
  });
  expect(await snapshot(local.home)).toEqual(initial);

  const noTools = await reconcile([personalClient], urls, true);
  expect(noTools.unavailable).toEqual([
    {
      endpoint: work.resource,
      detail: expect.stringContaining("No callable server"),
    },
  ]);
  const partial = await reconcile([personalClient], [personal.resource], false);
  expect(partial.unverifiedRemovals).toEqual([work.resource]);
  expect(await snapshot(local.home)).toEqual(initial);

  const signedOut = shortcutClient(
    work.resource,
    "expired-fixture-authorization",
  );
  expect(
    (await reconcile([signedOut, personalClient], urls, true)).unavailable,
  ).toEqual([
    { endpoint: work.resource, detail: expect.stringContaining("401") },
  ]);
  expect(await snapshot(local.home)).toEqual(initial);
  afterWorkCatalog = async () => {
    afterWorkCatalog = undefined;
    const renamed = await owner(`connections/${shared.id}`, "PATCH", {
      ...shared.settings,
      name: "Notion Team",
      revision: shared.revision,
    });
    expect(readOwnerConnection(renamed).id).toBe(shared.id);
  };
  offline = false;
  const oldSkill = join(local.directory, "pbc-notion-work", "SKILL.md");
  const oldBundle = await snapshot(oldSkill);
  const disagreement = await reconcile(
    [workClient, personalClient],
    urls,
    true,
  );
  expect(disagreement).toMatchObject({
    updated: [],
    conflicts: [expect.stringContaining(shared.id)],
  });
  expect(await snapshot(oldSkill)).toEqual(oldBundle);

  offline = true;
  const applied = await reconcile([signedOut, personalClient], urls, true);
  expect(applied).toMatchObject({
    updated: ["pbc-notion-team"],
    removed: [],
    unavailable: [{ endpoint: work.resource }],
  });
  expect(await readlink(join(local.links, "pbc-notion-team"))).toBe(
    join(local.directory, "pbc-notion-team"),
  );
  await expect(
    lstat(join(local.directory, "pbc-notion-work")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  const manifestPath = join(local.directory, ".patchbay-shortcuts.json");
  const manifestText = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(manifestText);
  expect(manifest.endpoints[work.resource].entries).toContainEqual(
    expect.objectContaining({ name: "pbc-notion-work" }),
  );
  expect(manifest.endpoints[personal.resource].entries).toContainEqual(
    expect.objectContaining({ name: "pbc-notion-team" }),
  );

  const beforeFailure = await snapshot(local.home);
  const allFailed = await reconcile(
    [workClient, shortcutClient(personal.resource, "expired")],
    urls,
    true,
  );
  expect(allFailed.unavailable.map(({ endpoint }) => endpoint)).toEqual(urls);
  expect(await snapshot(local.home)).toEqual(beforeFailure);
  await reconcile([], [], true);
  expect(await snapshot(local.home)).toEqual(beforeFailure);
  await expect(
    filesystemShortcutClient(local.home, personalClient, {
      ...choices,
      setup: "different-setup",
    })(syncPrompt),
  ).rejects.toThrow("another setup");
  expect(await snapshot(local.home)).toEqual(beforeFailure);
  await unlink(local.settings);
  const withoutSettings = await snapshot(local.home);
  await expect(
    filesystemShortcutClient(local.home, personalClient, {
      ...choices,
      setup: "different-setup",
    })(syncPrompt),
  ).rejects.toThrow("another setup");
  expect(await snapshot(local.home)).toEqual(withoutSettings);

  const hidden = shortcutClient(work.resource, workToken.access_token, {
    server: { key: "work-host-entry", resourceVerified: false },
  });
  const opaqueHome = join(installation.directory, "opaque-home");
  await mkdir(opaqueHome);
  const reconcileOpaque = (
    clients: (typeof hidden)[],
    configured: string[],
  ) => {
    return filesystemShortcutClient(
      opaqueHome,
      { clients, inventory: { complete: true, urls: configured } },
      {
        ...choices,
        directory: "~/skills",
        symlinkDirectories: [],
      },
    )(syncPrompt);
  };
  expect(
    (await reconcileOpaque([hidden, personalClient], [personal.resource]))
      .installed,
  ).toHaveLength(2);
  expect(
    (await reconcileOpaque([personalClient], [personal.resource]))
      .unverifiedRemovals,
  ).toEqual(["harness:work-host-entry"]);
  const bound = shortcutClient(work.resource, workToken.access_token, {
    server: { key: "work-host-entry", resourceVerified: true },
  });
  expect(
    (await reconcileOpaque([bound, personalClient], urls)).installed,
  ).toEqual([]);
  const opaqueManifest = join(opaqueHome, "skills", ".patchbay-shortcuts.json");
  const boundManifestText = await readFile(opaqueManifest, "utf8");
  const boundManifest = JSON.parse(boundManifestText);
  expect(Object.keys(boundManifest.endpoints).sort()).toEqual(urls.toSorted());
  expect(
    (await reconcileOpaque([personalClient], [personal.resource])).removed,
  ).toEqual(["pbc-cloudflare-acme"]);
});

test("newly bound aliases retain all saved catalogs until their URL supplies a complete catalog", async ({
  installation,
  journey,
  page,
}) => {
  const { app, client, group, owner } = journey;
  const personal = await app.group("Personal");
  const token = await client.enroll(page, group.resource, group.password);
  const personalToken = await client.enroll(
    page,
    personal.resource,
    personal.password,
  );
  const personalClient = shortcutClient(
    personal.resource,
    personalToken.access_token,
  );
  const canonical = shortcutClient(group.resource, token.access_token);
  const alias = (key: string, resourceVerified: boolean) =>
    shortcutClient(
      group.resource,
      resourceVerified ? "signed-out" : token.access_token,
      { server: { key, resourceVerified } },
    );
  const first = alias("first-work-alias", false);
  const second = alias("second-work-alias", false);
  const local = await clientHome(installation);
  const urls = [group.resource, personal.resource];
  const sync = (clients: (typeof canonical)[]) =>
    filesystemShortcutClient(
      local.home,
      {
        clients: [...clients, personalClient],
        inventory: { complete: true, urls },
      },
      {
        setup,
        directory: local.directory,
        symlinkDirectories: [local.links],
      },
    )(syncPrompt);

  const original = await connection(journey, "Original Work");
  expect((await sync([canonical])).installed).toEqual(["pbc-original-work"]);
  await changeGrant(owner, group.id, original.id);
  const firstOnly = await connection(journey, "First Alias Work");
  expect((await sync([first])).installed).toEqual(["pbc-first-alias-work"]);
  await changeGrant(owner, group.id, firstOnly.id);
  await connection(journey, "Second Alias Work");
  expect((await sync([second])).installed).toEqual(["pbc-second-alias-work"]);
  const before = await snapshot(local.home);

  const unavailable = await sync([
    alias("first-work-alias", true),
    alias("second-work-alias", true),
  ]);
  expect(unavailable).toMatchObject({
    removed: [],
    unavailable: [{ endpoint: group.resource }],
  });
  expect(await snapshot(local.home)).toEqual(before);

  const refreshed = await sync([
    canonical,
    alias("first-work-alias", true),
    alias("second-work-alias", true),
  ]);
  expect(refreshed.removed.sort()).toEqual([
    "pbc-first-alias-work",
    "pbc-original-work",
  ]);
  const manifest = JSON.parse(
    await readFile(join(local.directory, ".patchbay-shortcuts.json"), "utf8"),
  );
  expect(Object.keys(manifest.endpoints).sort()).toEqual(urls.toSorted());
  expect(await readlink(join(local.links, "pbc-second-alias-work"))).toBe(
    join(local.directory, "pbc-second-alias-work"),
  );
});

test("a working configured alias supplies the catalog and routing when the first alias needs sign-in", async ({
  installation,
  journey,
  page,
}) => {
  const { client, group, upstream } = journey;
  await connection(journey, "Notion Work");
  const token = await client.enroll(page, group.resource, group.password);
  const firstAlias = shortcutClient(group.resource, "expired", {
    server: { key: "first-work-alias", resourceVerified: true },
  });
  const workingAlias = shortcutClient(group.resource, token.access_token, {
    server: { key: "working-work-alias", resourceVerified: true },
  });
  const local = await clientHome(installation);
  const sync = filesystemShortcutClient(
    local.home,
    {
      clients: [firstAlias, workingAlias],
      inventory: { complete: true, urls: [group.resource] },
    },
    { setup, directory: local.directory, symlinkDirectories: [] },
  );
  expect(await sync(syncPrompt)).toMatchObject({
    installed: ["pbc-notion-work"],
    unavailable: [],
  });
  const manifestText = await readFile(
    join(local.directory, ".patchbay-shortcuts.json"),
    "utf8",
  );
  const manifest = JSON.parse(manifestText);
  expect(Object.keys(manifest.endpoints)).toEqual([group.resource]);

  const content = await readFile(
    join(local.directory, "pbc-notion-work", "SKILL.md"),
    "utf8",
  );
  const result = await firstAlias.use(
    content,
    {
      group: "Work",
      query: "search",
      arguments: { query: "fixture note" },
    },
    [workingAlias],
  );
  expect(result.content).toEqual([
    { type: "text", text: "Selected account result" },
  ]);
  expect(upstream.sideEffects()).toBe(1);
});

test("a shared shortcut uses a permitted group and stops after possible dispatch", async ({
  installation,
  journey,
  page,
}) => {
  const { app, client, owner, upstream, group: work } = journey;
  const personal = await app.group("Personal");
  const shared = await connection(journey, "Notion Work");
  await changeGrant(owner, work.id, shared.id, "selected");
  await changeGrant(owner, personal.id, shared.id, "all");
  const workToken = await client.enroll(page, work.resource, work.password);
  const personalToken = await client.enroll(
    page,
    personal.resource,
    personal.password,
  );
  let revokeOnCall = false;
  let dropReply = false;
  const attempted: string[] = [];
  const transport: typeof rpc = async (resource, token, name, args) => {
    const isInvocation =
      name === "patchbay.call" &&
      args &&
      "connectionId" in args &&
      args.connectionId === shared.id;
    if (isInvocation) {
      attempted.push(resource);
      if (resource === work.resource && revokeOnCall) {
        revokeOnCall = false;
        await changeGrant(owner, work.id, shared.id, "selected");
      }
    }
    const response = await rpc(resource, token, name, args);
    if (isInvocation && dropReply) {
      throw new Error("Lost tool response");
    }
    return response;
  };
  const workClient = shortcutClient(work.resource, workToken.access_token, {
    transport,
  });
  const personalClient = shortcutClient(
    personal.resource,
    personalToken.access_token,
    { transport },
  );
  const local = await clientHome(installation);
  const sync = filesystemShortcutClient(
    local.home,
    {
      clients: [workClient, personalClient],
      inventory: { complete: true, urls: [work.resource, personal.resource] },
    },
    { setup, directory: local.directory, symlinkDirectories: [local.links] },
  );
  expect((await sync(syncPrompt)).installed).toEqual(["pbc-notion-work"]);
  const content = await readFile(
    join(local.directory, "pbc-notion-work", "SKILL.md"),
    "utf8",
  );
  const before = await snapshot(local.home);
  const selection = { query: "search", arguments: { query: "fixture note" } };

  const result = await workClient.use(content, selection, [personalClient]);
  expect(result.content).toEqual([
    { type: "text", text: "Selected account result" },
  ]);
  expect(attempted.splice(0)).toEqual([personal.resource]);
  for (const group of ["Work", work.id]) {
    await expect(
      workClient.use(content, { ...selection, group }, [personalClient]),
    ).rejects.toThrow("No permitted tool");
  }
  expect(attempted).toEqual([]);
  expect(upstream.sideEffects()).toBe(1);

  await changeGrant(owner, work.id, shared.id, "all");
  revokeOnCall = true;
  await workClient.use(content, selection, [personalClient]);
  expect(attempted.splice(0)).toEqual([work.resource, personal.resource]);
  expect(upstream.sideEffects()).toBe(2);

  await changeGrant(owner, work.id, shared.id, "all");
  revokeOnCall = true;
  await expect(
    workClient.use(content, { ...selection, group: "Work" }, [personalClient]),
  ).rejects.toThrow("TOOL_UNAVAILABLE");
  expect(attempted.splice(0)).toEqual([work.resource]);
  expect(upstream.sideEffects()).toBe(2);

  await changeGrant(owner, work.id, shared.id, "all");
  upstream.controls.callMode = "reset";
  await expect(
    workClient.use(content, selection, [personalClient]),
  ).rejects.toMatchObject({ mayHaveExecuted: true });
  expect(attempted.splice(0)).toEqual([work.resource]);
  expect(upstream.sideEffects()).toBe(3);

  delete upstream.controls.callMode;
  dropReply = true;
  await expect(
    workClient.use(content, selection, [personalClient]),
  ).rejects.toThrow("Lost tool response");
  expect(attempted).toEqual([work.resource]);
  expect(upstream.sideEffects()).toBe(4);
  expect(await snapshot(local.home)).toEqual(before);
});

test("an unavailable group with the same label requires an explicit group UUID", async ({
  installation,
  journey,
  page,
}) => {
  const { app, client, owner, upstream, group: work } = journey;
  const otherWork = await app.group("Work");
  const shared = await connection(journey, "Notion Work");
  await changeGrant(owner, otherWork.id, shared.id, "all");
  const workToken = await client.enroll(page, work.resource, work.password);
  const otherToken = await client.enroll(
    page,
    otherWork.resource,
    otherWork.password,
  );
  const workClient = shortcutClient(work.resource, workToken.access_token);
  const otherClient = shortcutClient(
    otherWork.resource,
    otherToken.access_token,
  );
  const unavailable = shortcutClient(otherWork.resource, "expired");
  const local = await clientHome(installation);
  const sync = filesystemShortcutClient(
    local.home,
    {
      clients: [workClient, otherClient],
      inventory: { complete: true, urls: [work.resource, otherWork.resource] },
    },
    { setup, directory: local.directory, symlinkDirectories: [] },
  );
  expect((await sync(syncPrompt)).installed).toEqual(["pbc-notion-work"]);
  const content = await readFile(
    join(local.directory, "pbc-notion-work", "SKILL.md"),
    "utf8",
  );
  const selection = {
    group: "Work",
    query: "search",
    arguments: { query: "fixture note" },
  };
  await expect(
    workClient.use(content, selection, [otherClient]),
  ).rejects.toThrow("Select a group by ID");
  await expect(
    workClient.use(content, selection, [unavailable]),
  ).rejects.toThrow("Select a group by ID");
  await expect(
    workClient.use(content, { ...selection, group: otherWork.id }, [
      unavailable,
    ]),
  ).rejects.toThrow("No confirmed endpoint");
  expect(upstream.sideEffects()).toBe(0);

  await workClient.use(content, { ...selection, group: work.id }, [
    unavailable,
  ]);
  expect(upstream.sideEffects()).toBe(1);
});

for (const [kind, existing] of [
  [
    "Markdown guidance",
    "# Personal guidance\n\nLeave my other skills alone.\n",
  ],
  [
    "unrelated frontmatter",
    "---\r\neditor: personal\r\n---\r\n\r\n# Personal guidance\r\n",
  ],
] as const) {
  test(`first successful sync adds skills preferences to existing ${kind}`, async ({
    installation,
    journey,
    page,
  }) => {
    const { client, group } = journey;
    const token = await client.enroll(page, group.resource, group.password);
    await connection(journey, "Notion Work");
    const local = await clientHome(installation);
    await mkdir(dirname(local.settings), { recursive: true });
    await writeFile(local.settings, existing);
    const choices = {
      setup,
      directory: local.directory,
      symlinkDirectories: [],
    };
    const unavailable = shortcutClient(group.resource, "signed-out");
    const untouched = await snapshot(local.home);
    await filesystemShortcutClient(
      local.home,
      unavailable,
      choices,
    )(syncPrompt);
    expect(await snapshot(local.home)).toEqual(untouched);

    const harness = shortcutClient(group.resource, token.access_token);
    const sync = filesystemShortcutClient(local.home, harness, choices);
    expect((await sync(syncPrompt)).installed).toEqual(["pbc-notion-work"]);
    const settings = await readFile(local.settings, "utf8");
    const skills = settings.match(/^skills: (\{.*\})\r?$/m)?.[1];
    expect(JSON.parse(skills ?? "{}")).toEqual({
      version: 1,
      ...choices,
    });
    if (existing.startsWith("---")) {
      expect(settings.replace(/^skills: .*\r?\n/m, "")).toBe(existing);
    } else {
      expect(settings.replace(/^---\nskills: .*\n---\n/, "")).toBe(existing);
    }
    const installed = await snapshot(local.home);
    expect((await sync(syncPrompt)).installed).toEqual([]);
    expect(await snapshot(local.home)).toEqual(installed);
  });
}

test("a concurrent sync cannot read a newer catalog while an older sync holds the destination", async ({
  installation,
  journey,
  page,
}) => {
  const { client, group } = journey;
  const token = await client.enroll(page, group.resource, group.password);
  const local = await clientHome(installation);
  const choices = { setup, directory: local.directory, symlinkDirectories: [] };
  let markCaptured = () => {};
  const captured = new Promise<void>((resolve) => {
    markCaptured = resolve;
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const older = shortcutClient(group.resource, token.access_token, {
    afterCatalogPage: async (complete) => {
      if (complete) {
        markCaptured();
        await held;
      }
    },
  });
  const current = shortcutClient(group.resource, token.access_token);
  const sync = filesystemShortcutClient(local.home, current, choices);
  expect((await sync(syncPrompt)).installed).toEqual([]);

  const first = filesystemShortcutClient(
    local.home,
    older,
    choices,
  )(syncPrompt);
  const firstResult = Promise.allSettled([first]);
  let overlap: PromiseSettledResult<Awaited<ReturnType<typeof sync>>>[];
  try {
    await Promise.race([captured, first]);
    await connection(journey, "Notion Work");
    overlap = await Promise.allSettled([sync(syncPrompt)]);
  } finally {
    release();
    await firstResult;
  }

  expect(overlap).toEqual([
    {
      status: "rejected",
      reason: expect.objectContaining({
        message: "This destination already has a sync in progress",
      }),
    },
  ]);
  expect(await firstResult).toEqual([
    {
      status: "fulfilled",
      value: expect.objectContaining({ installed: [], removed: [] }),
    },
  ]);
  expect((await sync(syncPrompt)).installed).toEqual(["pbc-notion-work"]);
  expect(
    await readFile(
      join(local.directory, "pbc-notion-work", "SKILL.md"),
      "utf8",
    ),
  ).toContain("name: pbc-notion-work");
});

test("direct install and even a partially received failed catalog leave the local state intact", async ({
  installation,
  journey,
  page,
}) => {
  const { app, client, group, owner } = journey;
  const token = await client.enroll(page, group.resource, group.password);
  await connection(journey, "Notion Work");
  await connection(journey, "Cloudflare Acme");
  const local = await clientHome(installation);
  const choices = {
    setup,
    directory: "~/.claude/skills",
    symlinkDirectories: [],
  };
  const harness = shortcutClient(group.resource, token.access_token);
  const sync = filesystemShortcutClient(local.home, harness, choices);
  const result = await sync(syncPrompt);
  expect(result.installed.sort()).toEqual([
    "pbc-cloudflare-acme",
    "pbc-notion-work",
  ]);
  const direct = join(local.links, "pbc-notion-work");
  expect((await lstat(direct)).isDirectory()).toBe(true);
  expect((await lstat(join(direct, "SKILL.md"))).isFile()).toBe(true);
  const manifest = await readFile(
    join(local.links, ".patchbay-shortcuts.json"),
    "utf8",
  );
  expect(Object.values(JSON.parse(manifest).installed)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ path: join(direct, "SKILL.md"), links: [] }),
    ]),
  );
  const before = await snapshot(local.home);
  let revokedAfterIntermediatePage = false;
  const interrupted = shortcutClient(group.resource, token.access_token, {
    afterCatalogPage: async (complete) => {
      if (complete) {
        return;
      }
      const authorizations = await app.authorizations(group.id);
      const authorization = ownerAuthorization.parse(
        authorizations.find((item) => item.clientId === client.id),
      );
      const revoked = await owner(
        `access-groups/${group.id}/authorizations/${authorization.id}`,
        "DELETE",
      );
      expect(revoked.status).toBe(200);
      revokedAfterIntermediatePage = revoked.status === 200;
    },
  });
  const failed = await filesystemShortcutClient(
    local.home,
    interrupted,
    choices,
  )(syncPrompt);
  expect(revokedAfterIntermediatePage).toBe(true);
  expect(failed).toMatchObject({
    installed: [],
    updated: [],
    removed: [],
    unavailable: [{ endpoint: group.resource, detail: expect.any(String) }],
  });
  expect(await snapshot(local.home)).toEqual(before);

  const fresh = join(installation.directory, "empty-home");
  await mkdir(fresh);
  const untouched = await snapshot(fresh);
  const failedFirst = await filesystemShortcutClient(
    fresh,
    interrupted,
    choices,
  )(syncPrompt);
  expect(failedFirst.unavailable[0]?.endpoint).toBe(group.resource);
  expect(await snapshot(fresh)).toEqual(untouched);
});

test("a stale bundle revision relists a real catalog and applies only the current rename", async ({
  installation,
  journey,
  page,
}) => {
  const { client, group, owner } = journey;
  const token = await client.enroll(page, group.resource, group.password);
  const work = await connection(journey, "Notion Work");
  const local = await clientHome(installation);
  const choices = { setup, directory: local.directory, symlinkDirectories: [] };
  const stable = shortcutClient(group.resource, token.access_token);
  expect(
    (await filesystemShortcutClient(local.home, stable, choices)(syncPrompt))
      .installed,
  ).toEqual(["pbc-notion-work"]);
  let revision = work.revision;
  async function renameWork(name: string) {
    const renamed = await owner(`connections/${work.id}`, "PATCH", {
      ...work.settings,
      name,
      revision,
    });
    const updated = readOwnerConnection(renamed);
    expect(updated.id).toBe(work.id);
    revision = updated.revision;
  }
  await renameWork("Notion Draft");

  const renamesDuringListing = ["Notion Team"];
  const racing = shortcutClient(group.resource, token.access_token, {
    afterCatalogPage: async (complete) => {
      const name = complete ? renamesDuringListing.shift() : undefined;
      if (name) {
        await renameWork(name);
      }
    },
  });
  const appliedPaths = new Set<string>();
  const sync = filesystemShortcutClient(local.home, racing, choices);
  const report = await sync(syncPrompt, (action) =>
    appliedPaths.add(action.path),
  );
  expect(report).toMatchObject({
    updated: ["pbc-notion-team"],
    conflicts: [],
    bundleFailures: [],
  });
  const skill = (name: string) => join(local.directory, name, "SKILL.md");
  expect(appliedPaths).toEqual(
    new Set([skill("pbc-notion-team"), skill("pbc-notion-work")]),
  );
  await expect(lstat(skill("pbc-notion-work"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  await expect(lstat(skill("pbc-notion-draft"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  const protocol = await stable.bootstrap(syncPrompt);
  const catalog = await protocol.catalog();
  const [entry] = catalog.entries;
  if (!entry) {
    throw new Error("Expected the renamed catalog entry");
  }
  const bytes = await protocol.bundle(catalog, entry);
  expect(await readFile(skill("pbc-notion-team"), "utf8")).toBe(bytes);

  await renameWork("Notion Candidate");
  renamesDuringListing.push("Notion Next", "Notion Latest", "Notion Too Late");
  appliedPaths.clear();
  const failed = await sync(syncPrompt, (action) =>
    appliedPaths.add(action.path),
  );
  expect(failed).toMatchObject({
    updated: [],
    bundleFailures: ["pbc-notion-next: SKILL_REVISION_CHANGED"],
  });
  expect(renamesDuringListing).toEqual(["Notion Too Late"]);
  expect(appliedPaths.size).toBe(0);
  expect(await readFile(skill("pbc-notion-team"), "utf8")).toBe(bytes);
});

test("a rename discovered during recovery leaves a now-stale pending journal untouched", async ({
  installation,
  journey,
  page,
}) => {
  const { client, group, owner } = journey;
  const token = await client.enroll(page, group.resource, group.password);
  const work = await connection(journey, "Notion Work");
  const local = await clientHome(installation);
  const choices = { setup, directory: local.directory, symlinkDirectories: [] };
  const stable = shortcutClient(group.resource, token.access_token);
  const sync = filesystemShortcutClient(local.home, stable, choices);
  await sync(syncPrompt);
  const draft = readOwnerConnection(
    await owner(`connections/${work.id}`, "PATCH", {
      ...work.settings,
      name: "Notion Draft",
      revision: work.revision,
    }),
  );
  const draftSkill = join(local.directory, "pbc-notion-draft", "SKILL.md");
  await expect(
    sync(syncPrompt, (action, phase) => {
      if (phase === "action-applied" && action.path === draftSkill) {
        throw new Error("Interrupted after publishing the draft skill");
      }
    }),
  ).rejects.toThrow("Interrupted after publishing the draft skill");
  const before = await snapshot(local.home);

  let renamed = false;
  const racing = shortcutClient(group.resource, token.access_token, {
    afterCatalogPage: async (complete) => {
      if (complete && !renamed) {
        renamed = true;
        expect(
          readOwnerConnection(
            await owner(`connections/${work.id}`, "PATCH", {
              ...work.settings,
              name: "Notion Team",
              revision: draft.revision,
            }),
          ).id,
        ).toBe(work.id);
      }
    },
  });
  const report = await filesystemShortcutClient(
    local.home,
    racing,
    choices,
  )(syncPrompt);
  expect(report).toMatchObject({
    updated: [],
    conflicts: [
      expect.stringContaining(
        "A fresh catalog does not support the pending update",
      ),
    ],
  });
  expect(await snapshot(local.home)).toEqual(before);
});

test("a journal resumes a rename and a later grant revocation removes only managed paths", async ({
  installation,
  journey,
  page,
}) => {
  const { client, group, owner } = journey;
  const token = await client.enroll(page, group.resource, group.password);
  const work = await connection(journey, "Notion Work");
  const acme = await connection(journey, "Cloudflare Acme");
  const local = await clientHome(installation);
  const harness = shortcutClient(group.resource, token.access_token);
  const sync = filesystemShortcutClient(local.home, harness, {
    setup,
    directory: local.directory,
    symlinkDirectories: [local.links],
  });
  const initial = await sync(syncPrompt);
  expect(initial.installed).toHaveLength(2);

  const newName = "pbc-notion-team";
  const previous = join(local.directory, "pbc-notion-work");
  const next = join(local.directory, newName);
  const nextSkill = join(next, "SKILL.md");
  const previousLink = join(local.links, "pbc-notion-work");
  const nextLink = join(local.links, newName);
  const manifestPath = join(local.directory, ".patchbay-shortcuts.json");
  const journalPath = join(local.directory, ".patchbay-shortcuts.pending.json");
  const beforeManifest = await readFile(manifestPath, "utf8");
  const renamed = await owner(`connections/${work.id}`, "PATCH", {
    ...work.settings,
    name: "Notion Team",
    revision: work.revision,
  });
  expect(readOwnerConnection(renamed).id).toBe(work.id);

  await expect(
    sync(syncPrompt, (action, phase) => {
      if (action.path === nextSkill && phase === "directory-claimed") {
        throw new Error("Interrupted after claiming the replacement directory");
      }
    }),
  ).rejects.toThrow("Interrupted after claiming");
  expect(await readdir(next)).toEqual([]);
  expect(await readlink(previousLink)).toBe(previous);
  expect(await readFile(manifestPath, "utf8")).toBe(beforeManifest);
  expect((await lstat(journalPath)).isFile()).toBe(true);

  // The pending journal alone cannot authorize replay without a complete catalog.
  const beforeFailure = await snapshot(local.home);
  const unavailable = shortcutClient(
    group.resource,
    "unavailable-authorization",
  );
  const failed = await filesystemShortcutClient(local.home, unavailable, {
    setup,
    directory: local.directory,
    symlinkDirectories: [local.links],
  })(syncPrompt);
  expect(failed.unavailable[0]?.endpoint).toBe(group.resource);
  expect(await snapshot(local.home)).toEqual(beforeFailure);

  const originalDirectory = join(local.directory, "held-original-directory");
  await rename(next, originalDirectory);
  await mkdir(next);
  const beforeReplacement = await snapshot(local.home);
  const replacement = await sync(syncPrompt);
  expect(replacement.conflicts).toEqual([expect.stringContaining(nextSkill)]);
  expect(await snapshot(local.home)).toEqual(beforeReplacement);
  await rmdir(next);
  await rename(originalDirectory, next);

  await expect(
    sync(syncPrompt, (action, phase) => {
      if (action.path === nextSkill && phase === "file-staged") {
        throw new Error("Interrupted after staging the replacement file");
      }
    }),
  ).rejects.toThrow("Interrupted after staging");
  const names = await readdir(next);
  expect(names).toEqual([expect.stringMatching(/^\.patchbay-stage-/)]);
  await expect(lstat(nextSkill)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(manifestPath, "utf8")).toBe(beforeManifest);

  await expect(
    sync(syncPrompt, (action, phase) => {
      if (action.path === nextSkill && phase === "action-applied") {
        throw new Error("Interrupted after publishing the replacement file");
      }
    }),
  ).rejects.toThrow("Interrupted after publishing");
  const publishedContent = await readFile(nextSkill, "utf8");
  expect(publishedContent).toContain("name: pbc-notion-team");
  await writeFile(nextSkill, "A conflicting local edit during recovery");
  const beforeConflict = await snapshot(local.home);
  const conflict = await sync(syncPrompt);
  expect(conflict.conflicts).toEqual([expect.stringContaining(nextSkill)]);
  expect(await snapshot(local.home)).toEqual(beforeConflict);
  await writeFile(nextSkill, publishedContent);
  const published = await lstat(nextSkill, { bigint: true });

  const resumed = await sync(syncPrompt);
  expect(resumed.conflicts).toEqual([]);
  expect(resumed.updated).toEqual([newName]);
  expect((await lstat(nextSkill, { bigint: true })).mtimeNs).toBe(
    published.mtimeNs,
  );
  expect(await readlink(nextLink)).toBe(next);
  await expect(lstat(previous)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(lstat(previousLink)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(lstat(journalPath)).rejects.toMatchObject({ code: "ENOENT" });
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  expect(Object.entries(manifest.installed)).toContainEqual([
    `${manifest.endpoints[group.resource].installationId}/${work.id}`,
    expect.objectContaining({ name: newName, path: nextSkill }),
  ]);

  const reserved = join(local.directory, "handwritten");
  await mkdir(reserved);
  await writeFile(join(reserved, "SKILL.md"), "Owner's local skill");
  await unlink(join(local.links, "pbc-cloudflare-acme"));
  await changeGrant(owner, group.id, acme.id);
  const acmeDirectory = join(local.directory, "pbc-cloudflare-acme");
  await expect(
    sync(syncPrompt, (action, phase) => {
      if (
        action.path === join(acmeDirectory, "SKILL.md") &&
        phase === "file-removed"
      ) {
        throw new Error("Interrupted before removing the empty directory");
      }
    }),
  ).rejects.toThrow("Interrupted before removing");
  expect(await readdir(acmeDirectory)).toEqual([]);
  const revoked = await sync(syncPrompt);
  expect(revoked.removed).toEqual(["pbc-cloudflare-acme"]);
  await expect(
    lstat(join(local.directory, "pbc-cloudflare-acme")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  await expect(
    lstat(join(local.links, "pbc-cloudflare-acme")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(join(reserved, "SKILL.md"), "utf8")).toBe(
    "Owner's local skill",
  );
  expect(await readlink(nextLink)).toBe(next);
});

test("an edited pending journal cannot adopt or remove a handwritten skill", async ({
  installation,
  journey,
  page,
}) => {
  const { client, group, owner } = journey;
  const token = await client.enroll(page, group.resource, group.password);
  const local = await clientHome(installation);
  const harness = shortcutClient(group.resource, token.access_token);
  const sync = filesystemShortcutClient(local.home, harness, {
    setup,
    directory: local.directory,
    symlinkDirectories: [],
  });
  const managed = await connection(journey, "Notion Work");
  expect((await sync(syncPrompt)).installed).toEqual(["pbc-notion-work"]);

  const handwritten = await connection(journey, "Local Notes");
  const protocol = await harness.bootstrap(syncPrompt);
  const catalog = await protocol.catalog();
  const entry = catalog.entries.find(
    ({ connectionId }) => connectionId === handwritten.id,
  );
  if (!entry) {
    throw new Error("Expected the Local Notes catalog entry");
  }
  const path = join(local.directory, entry.name, "SKILL.md");
  const bytes = await protocol.bundle(catalog, entry);
  await mkdir(dirname(path));
  await writeFile(path, bytes);
  const handwrittenIdentity = `${catalog.installationId}/${handwritten.id}`;
  const managedIdentity = `${catalog.installationId}/${managed.id}`;
  const claim = {
    name: entry.name,
    path,
    revision: entry.revision,
    fileSha256: entry.revision.slice(7),
    links: [],
  };

  await connection(journey, "Cloudflare Acme");
  await expect(
    sync(syncPrompt, (_action, phase) => {
      if (phase === "directory-claimed") {
        throw new Error("Interrupted after publishing the pending journal");
      }
    }),
  ).rejects.toThrow("Interrupted after publishing the pending journal");
  const journalPath = join(local.directory, protocol.journalName);
  const authentic = JSON.parse(await readFile(journalPath, "utf8"));
  const foreignOwnership = structuredClone(authentic);
  foreignOwnership.nextManifest.installed[handwrittenIdentity] = claim;
  delete foreignOwnership.nextManifest.installed[managedIdentity];
  const omittedInstallAction = {
    ...authentic,
    identity: handwrittenIdentity,
    actions: [],
    nextManifest: {
      ...authentic.previousManifest,
      installed: {
        ...authentic.previousManifest.installed,
        [handwrittenIdentity]: claim,
      },
    },
  };

  for (const edited of [foreignOwnership, omittedInstallAction]) {
    await writeFile(journalPath, JSON.stringify(edited));
    const before = await snapshot(local.home);
    expect((await sync(syncPrompt)).conflicts).toEqual([
      expect.stringContaining(journalPath),
    ]);
    expect(await snapshot(local.home)).toEqual(before);
  }

  await changeGrant(owner, group.id, handwritten.id);
  const directory = await lstat(dirname(path), { bigint: true });
  const fabricatedRemoval = {
    ...authentic,
    identity: handwrittenIdentity,
    previousManifest: omittedInstallAction.nextManifest,
    nextManifest: authentic.previousManifest,
    actions: [
      {
        kind: "file",
        path,
        before: claim.fileSha256,
        after: null,
        directoryIdentity: `${directory.dev}:${directory.ino}:${directory.birthtimeNs}`,
      },
    ],
  };
  await writeFile(journalPath, JSON.stringify(fabricatedRemoval));
  const before = await snapshot(local.home);
  expect((await sync(syncPrompt)).conflicts).toEqual([
    expect.stringContaining(journalPath),
  ]);
  expect(await snapshot(local.home)).toEqual(before);
  expect(await readFile(path, "utf8")).toBe(bytes);
});

test("a published journal is verified and cleared while its endpoint is signed out", async ({
  installation,
  journey,
  page,
}) => {
  const { app, client, owner, group: work } = journey;
  const personal = await app.group("Personal");
  const workConnection = await connection(journey, "Notion Work");
  const personalConnection = await connection(journey, "Cloudflare Personal");
  await changeGrant(owner, work.id, personalConnection.id);
  const workToken = await client.enroll(page, work.resource, work.password);
  const personalToken = await client.enroll(
    page,
    personal.resource,
    personal.password,
  );
  const workClient = shortcutClient(work.resource, workToken.access_token);
  const signedOut = shortcutClient(work.resource, "expired");
  const personalClient = shortcutClient(
    personal.resource,
    personalToken.access_token,
  );
  const local = await clientHome(installation);
  const sync = (client: typeof workClient) => {
    return filesystemShortcutClient(
      local.home,
      {
        clients: [client, personalClient],
        inventory: { complete: true, urls: [work.resource, personal.resource] },
      },
      { setup, directory: local.directory, symlinkDirectories: [local.links] },
    );
  };
  expect((await sync(workClient)(syncPrompt)).installed).toEqual([
    "pbc-notion-work",
  ]);
  const renamed = await owner(`connections/${workConnection.id}`, "PATCH", {
    ...workConnection.settings,
    name: "Notion Team",
    revision: workConnection.revision,
  });
  expect(readOwnerConnection(renamed).id).toBe(workConnection.id);
  await expect(
    sync(workClient)(syncPrompt, (_, phase) => {
      if (phase === "manifest-published") {
        throw new Error("Interrupted after manifest commit");
      }
    }),
  ).rejects.toThrow("Interrupted after manifest commit");

  const manifestPath = join(local.directory, ".patchbay-shortcuts.json");
  const journalPath = join(local.directory, ".patchbay-shortcuts.pending.json");
  const manifestText = await readFile(manifestPath, "utf8");
  const journalText = await readFile(journalPath, "utf8");
  expect(JSON.parse(manifestText)).toEqual(
    JSON.parse(journalText).nextManifest,
  );
  const renamedLink = join(local.links, "pbc-notion-team");
  const renamedDirectory = await readlink(renamedLink);
  await changeGrant(owner, personal.id, personalConnection.id, "all");

  await unlink(renamedLink);
  await symlink(local.home, renamedLink);
  const changedLink = await sync(signedOut)(syncPrompt);
  expect(changedLink.conflicts).toEqual([expect.stringContaining(renamedLink)]);
  expect(changedLink.installed).toEqual([]);
  expect(await readFile(journalPath, "utf8")).toBe(journalText);
  await unlink(renamedLink);
  await symlink(renamedDirectory, renamedLink);

  const recovered = await sync(signedOut)(syncPrompt);
  expect(recovered).toMatchObject({
    installed: ["pbc-cloudflare-personal"],
    conflicts: [],
    unavailable: [{ endpoint: work.resource }],
  });
  await expect(lstat(journalPath)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readlink(renamedLink)).toBe(renamedDirectory);
  expect(await readlink(join(local.links, "pbc-cloudflare-personal"))).toBe(
    join(local.directory, "pbc-cloudflare-personal"),
  );
});

test("sync reports and preserves edited skills, replaced links and unrecorded occupants", async ({
  installation,
  journey,
  page,
}) => {
  const { client, group, owner } = journey;
  const token = await client.enroll(page, group.resource, group.password);
  const work = await connection(journey, "Notion Work");
  const acme = await connection(journey, "Cloudflare Acme");
  const harness = shortcutClient(group.resource, token.access_token);
  const local = await clientHome(installation);
  await mkdir(dirname(local.settings), { recursive: true });
  const described = await harness.bootstrap(syncPrompt);
  const sample = described.settingsExample;
  const guidance = sample
    .replace("claude-personal", setup)
    .replace("/home/example/dev/ai-skills", local.directory)
    .replace("/home/example/.claude/skills", local.links)
    .replace("\n---\n", "\nui: dark\n---\n")
    .concat("\nKeep personal skills here.\n");
  await writeFile(local.settings, guidance);
  const sync = filesystemShortcutClient(local.home, harness, {
    setup,
    directory: "~/unused-fallback",
    symlinkDirectories: [],
  });
  expect((await sync(syncPrompt)).installed).toHaveLength(2);

  const edited = join(local.directory, "pbc-notion-work/SKILL.md");
  await writeFile(edited, "My edits");
  const replaced = join(local.links, "pbc-cloudflare-acme");
  await unlink(replaced);
  const unrelatedTarget = join(local.home, "unrelated");
  await symlink(unrelatedTarget, replaced);
  const handwritten = join(local.directory, "pbc-home-notes/SKILL.md");
  await mkdir(dirname(handwritten));
  await writeFile(handwritten, "My handwritten skill");
  const unrecorded = join(local.links, "pbc-personal");
  const matchingTarget = join(local.directory, "pbc-personal");
  await symlink(matchingTarget, unrecorded);
  const empty = join(local.directory, "pbc-empty");
  await mkdir(empty);
  const emptyBefore = await lstat(empty, { bigint: true });

  const renamed = await owner(`connections/${work.id}`, "PATCH", {
    ...work.settings,
    name: "Notion Team",
    revision: work.revision,
  });
  expect(renamed.status).toBe(200);
  await changeGrant(owner, group.id, acme.id);
  await connection(journey, "Home Notes");
  await connection(journey, "Personal");
  await connection(journey, "Empty");
  const result = await sync(syncPrompt);
  expect(result.conflicts.sort()).toEqual(
    [edited, replaced, handwritten, unrecorded, join(empty, "SKILL.md")].sort(),
  );
  expect(result).toMatchObject({
    installed: [],
    updated: [],
    removed: [],
    unavailable: [],
  });
  expect(await readFile(edited, "utf8")).toBe("My edits");
  expect(await readlink(replaced)).toBe(unrelatedTarget);
  expect(await readFile(handwritten, "utf8")).toBe("My handwritten skill");
  expect(await readlink(unrecorded)).toBe(matchingTarget);
  expect(await readdir(empty)).toEqual([]);
  expect((await lstat(empty, { bigint: true })).ctimeNs).toBe(
    emptyBefore.ctimeNs,
  );
  expect(await readFile(local.settings, "utf8")).toBe(guidance);
  await expect(
    lstat(join(local.directory, "pbc-notion-team")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  const manifest = JSON.parse(
    await readFile(join(local.directory, ".patchbay-shortcuts.json"), "utf8"),
  );
  expect(Object.values(manifest.installed)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ path: edited }),
      expect.objectContaining({
        links: [expect.objectContaining({ path: replaced })],
      }),
    ]),
  );
  expect(Object.values(manifest.installed)).toHaveLength(2);
});

test("fixture rejects settings and roots that escape its isolated home before writing", async ({
  installation,
  journey,
  page,
}) => {
  const { client, group } = journey;
  const token = await client.enroll(page, group.resource, group.password);
  await connection(journey, "Notion Work");
  const harness = shortcutClient(group.resource, token.access_token);
  const local = await clientHome(installation);
  const outside = join(installation.directory, "outside-home");
  await mkdir(outside);
  await symlink(outside, join(local.home, "escape"));
  const choices = { setup, directory: local.directory, symlinkDirectories: [] };
  const before = await snapshot(outside);

  const outsideRoot = filesystemShortcutClient(local.home, harness, {
    ...choices,
    symlinkDirectories: ["~/escape/link-root"],
  });
  await expect(outsideRoot(syncPrompt)).rejects.toThrow(/isolated home/);
  expect(await snapshot(outside)).toEqual(before);
  await expect(lstat(local.directory)).rejects.toMatchObject({
    code: "ENOENT",
  });

  await symlink(outside, join(local.home, ".config"));
  const outsideSettings = filesystemShortcutClient(
    local.home,
    harness,
    choices,
  );
  await expect(outsideSettings(syncPrompt)).rejects.toThrow(/isolated home/);
  expect(await snapshot(outside)).toEqual(before);
  await expect(lstat(local.directory)).rejects.toMatchObject({
    code: "ENOENT",
  });

  const alteredPaths = {
    ...harness,
    async bootstrap(prompt: string) {
      const protocol = await harness.bootstrap(prompt);
      return { ...protocol, settingsPath: "~/../outside-home/settings.md" };
    },
  };
  const escapedSettings = filesystemShortcutClient(
    local.home,
    alteredPaths,
    choices,
  );
  await expect(escapedSettings(syncPrompt)).rejects.toThrow(/isolated home/);
  expect(await snapshot(outside)).toEqual(before);
});
