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
  const interrupted = shortcutClient(
    group.resource,
    token.access_token,
    async (complete) => {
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
  );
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
