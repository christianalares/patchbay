import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readlink,
  realpath,
  rename,
  rmdir,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { tryCatch } from "@patchbay/utils";
import { z } from "zod";
import {
  type Catalog,
  type CatalogEntry,
  catalogSchema,
  digest,
  hash,
  type shortcutClient,
  shortcutName,
} from "./connection-shortcut-client.js";

const preferencesSchema = z.strictObject({
  version: z.literal(1),
  setup: z.string().min(1),
  directory: z.string(),
  symlinkDirectories: z.array(z.string()),
});
const installedSchema = z.strictObject({
  name: shortcutName,
  path: z.string(),
  revision: z.string(),
  fileSha256: digest,
  links: z.array(z.strictObject({ path: z.string(), target: z.string() })),
});
const manifestSchema = z.strictObject({
  version: z.literal(1),
  setup: z.string(),
  directory: z.string(),
  endpoints: z.record(z.string(), catalogSchema),
  installed: z.record(z.string(), installedSchema),
});
const actionSchema = z.strictObject({
  kind: z.enum(["file", "link"]),
  path: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
});
const journalSchema = z.strictObject({
  version: z.literal(1),
  identity: z.string(),
  previousManifest: manifestSchema.nullable(),
  nextManifest: manifestSchema,
  actions: z.array(actionSchema),
});
type Preferences = z.infer<typeof preferencesSchema>;
type Installed = z.infer<typeof installedSchema>;
type Manifest = z.infer<typeof manifestSchema>;
type Action = z.infer<typeof actionSchema>;
type Journal = z.infer<typeof journalSchema>;
type Protocol = Awaited<
  ReturnType<ReturnType<typeof shortcutClient>["bootstrap"]>
>;
const activeRoots = new Set<string>();
const unexpected = Symbol("non-managed path");

function missing(error: Error) {
  return "code" in error && error.code === "ENOENT";
}

async function statPath(path: string) {
  const [error, stat] = await tryCatch(() => lstat(path));
  if (error && !missing(error)) {
    throw error;
  }
  return stat;
}

async function readRegular(path: string) {
  const [error, file] = await tryCatch(() => {
    return open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  });
  if (error) {
    if (missing(error)) {
      return undefined;
    }
    throw error;
  }

  try {
    const stat = await file.stat();
    if (!stat.isFile()) {
      throw new Error(`Expected a regular file at ${path}`);
    }
    return await file.readFile();
  } finally {
    await file.close();
  }
}

async function inspectPath(
  kind: Action["kind"],
  path: string,
  staged?: string,
) {
  if (kind === "link") {
    const stat = await statPath(path);
    if (!stat) {
      return null;
    }
    return stat.isSymbolicLink() ? readlink(path) : unexpected;
  }

  const directory = dirname(path);
  const stat = await statPath(directory);
  if (!stat) {
    return null;
  }
  if (!stat.isDirectory()) {
    return unexpected;
  }
  const names = await readdir(directory);
  const occupants = names.filter(
    (name) => !staged || name !== basename(staged),
  );
  if (occupants.length !== 1 || occupants[0] !== "SKILL.md") {
    return unexpected;
  }
  const skill = await statPath(path);
  if (!skill?.isFile()) {
    return unexpected;
  }
  const bytes = await readRegular(path);
  return bytes ? hash(bytes) : unexpected;
}

async function publish(
  path: string,
  content: string,
  replace: boolean,
  check?: (staged: string) => Promise<void>,
) {
  const staged = join(dirname(path), `.patchbay-stage-${randomUUID()}`);
  await writeFile(staged, content, { flag: "wx", mode: 0o600 });
  try {
    await check?.(staged);
    if (replace) {
      await rename(staged, path);
    } else {
      await link(staged, path);
    }
  } finally {
    if (await statPath(staged)) {
      await unlink(staged);
    }
  }
}

function unchanged(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function json(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

// The deterministic harness writes a JSON-style YAML flow mapping. Other
// frontmatter and the document body are left in place when reading preferences.
export function settingsDocument(skills: Preferences, guidance = "") {
  return `---\nskills: ${JSON.stringify(skills)}\n---\n${guidance}`;
}

function identityOf(catalog: Catalog, entry: CatalogEntry) {
  return `${catalog.installationId}/${entry.connectionId}`;
}

function layout(
  preferences: Preferences,
  name: string,
  revision: string,
): Installed {
  const directory = join(preferences.directory, shortcutName.parse(name));
  return {
    name,
    path: join(directory, "SKILL.md"),
    revision,
    fileSha256: digest.parse(revision.replace(/^sha256:/, "")),
    links: preferences.symlinkDirectories.map((root) => {
      return { path: join(root, name), target: directory };
    }),
  };
}

function paths(entry: Installed | undefined) {
  const recorded = new Map<string, { kind: Action["kind"]; state: string }>();
  if (entry) {
    recorded.set(entry.path, { kind: "file", state: entry.fileSha256 });
    for (const { path, target } of entry.links) {
      recorded.set(path, { kind: "link", state: target });
    }
  }
  return recorded;
}

async function plan(
  manifest: Manifest,
  identity: string,
  desired: Installed | undefined,
) {
  const before = paths(manifest.installed[identity]);
  const after = paths(desired);
  const occupied = new Set(
    Object.entries(manifest.installed).flatMap(([key, entry]) => {
      return key === identity ? [] : [...paths(entry).keys()];
    }),
  );
  const actions: Action[] = [];
  const conflicts: string[] = [];
  // Publish the new copy and links before removing old links and the old copy.
  const orderedPaths = new Set([
    ...after.keys(),
    ...[...before.keys()].reverse(),
  ]);
  for (const path of orderedPaths) {
    const prior = before.get(path);
    const next = after.get(path);
    const kind = prior?.kind ?? next?.kind;
    if (!kind || occupied.has(path)) {
      conflicts.push(path);
      continue;
    }
    const observed = await inspectPath(kind, path);
    if (observed !== null && observed !== prior?.state) {
      conflicts.push(path);
    } else if (observed !== (next?.state ?? null)) {
      actions.push({
        kind,
        path,
        before: observed,
        after: next?.state ?? null,
      });
    }
  }
  return { actions, conflicts };
}

async function applyAction(action: Action, content: string | undefined) {
  const { path, kind, before, after } = action;
  async function recheck(staged?: string) {
    const observed = await inspectPath(kind, path, staged);
    if (observed !== before) {
      throw new Error(`Managed path changed before publication: ${path}`);
    }
  }

  await recheck();
  if (after === null) {
    await unlink(path);
    if (kind === "file") {
      await rmdir(dirname(path));
    }
  } else if (kind === "link") {
    await symlink(after, path, "dir");
  } else if (content === undefined || hash(content) !== after) {
    throw new Error(`Expected a verified bundle for ${path}`);
  } else if (before === null) {
    await mkdir(dirname(path));
    await publish(path, content, false);
  } else {
    await publish(path, content, true, recheck);
  }
}

function validateManifest(
  manifest: Manifest,
  preferences: Preferences,
  endpoint: string,
) {
  if (
    manifest.setup !== preferences.setup ||
    manifest.directory !== preferences.directory ||
    Object.keys(manifest.endpoints).some((key) => key !== endpoint)
  ) {
    throw new Error("The destination belongs to another setup or endpoint");
  }
  for (const [identity, entry] of Object.entries(manifest.installed)) {
    if (
      !/^[a-f0-9-]{36}\/[a-f0-9-]{36}$/.test(identity) ||
      entry.revision !== `sha256:${entry.fileSha256}` ||
      !unchanged(entry, layout(preferences, entry.name, entry.revision))
    ) {
      throw new Error(`Invalid ownership record for ${identity}`);
    }
  }
}

function verifyJournal(
  journal: Journal,
  stored: Manifest | null,
  preferences: Preferences,
  endpoint: string,
) {
  const { previousManifest, nextManifest, identity, actions } = journal;
  validateManifest(nextManifest, preferences, endpoint);
  if (previousManifest) {
    validateManifest(previousManifest, preferences, endpoint);
  }
  if (
    !unchanged(stored, previousManifest) &&
    !unchanged(stored, nextManifest)
  ) {
    throw new Error("The manifest changed while an update was pending");
  }

  const before = paths(previousManifest?.installed[identity]);
  const after = paths(nextManifest.installed[identity]);
  for (const action of actions) {
    const prior = before.get(action.path);
    const next = after.get(action.path);
    if (
      action.kind !== (prior?.kind ?? next?.kind) ||
      (action.before !== null && action.before !== prior?.state) ||
      action.after !== (next?.state ?? null)
    ) {
      throw new Error(`Invalid pending action for ${action.path}`);
    }
  }
}

async function canonicalRoot(home: string, path: string) {
  function withinHome(path: string) {
    const fromHome = relative(home, path);
    return (
      isAbsolute(path) && !isAbsolute(fromHome) && !fromHome.startsWith("..")
    );
  }
  const expanded = path.startsWith("~/") ? join(home, path.slice(2)) : path;
  if (!withinHome(expanded)) {
    throw new Error("Fixture roots must be inside its isolated home");
  }
  await mkdir(expanded, { recursive: true });
  const root = await realpath(expanded);
  if (!withinHome(root)) {
    throw new Error("Fixture root resolves outside its isolated home");
  }
  return root;
}

export function filesystemShortcutClient(
  home: string,
  client: ReturnType<typeof shortcutClient>,
  choices: Pick<Preferences, "setup" | "directory" | "symlinkDirectories">,
) {
  return async function sync(
    prompt: string,
    afterAction?: (action: Readonly<Action>) => void,
  ) {
    const endpoint = client.endpoint;
    const report = {
      installed: [] as string[],
      updated: [] as string[],
      removed: [] as string[],
      conflicts: [] as string[],
      bundleFailures: [] as string[],
      unavailable: [] as { endpoint: string; detail: string }[],
    };
    function reportChange(
      previous: Installed | undefined,
      next: Installed | undefined,
    ) {
      if (next) {
        (previous ? report.updated : report.installed).push(next.name);
      } else if (previous) {
        report.removed.push(previous.name);
      }
    }

    const [catalogError, remote] = await tryCatch(async () => {
      const protocol = await client.bootstrap(prompt);
      const catalog = await protocol.catalog();
      return { protocol, catalog };
    });
    if (catalogError) {
      report.unavailable.push({ endpoint, detail: catalogError.message });
      return report;
    }
    const { protocol, catalog } = remote;
    if (
      !protocol.settingsPath.startsWith("~/") ||
      basename(protocol.manifestName) !== protocol.manifestName ||
      basename(protocol.journalName) !== protocol.journalName
    ) {
      throw new Error("Unexpected advertised local state paths");
    }
    const settingsPath = join(home, protocol.settingsPath.slice(2));
    const settingsBytes = await readRegular(settingsPath);
    const frontmatter = settingsBytes
      ?.toString()
      .match(/^---\n([\s\S]*?)\n---\n/)?.[1];
    const savedSkills = frontmatter?.match(/^skills: (\{.*\})$/m)?.[1];
    if (settingsBytes && !savedSkills) {
      throw new Error("Fixture settings require a version 1 skills mapping");
    }
    const saved = savedSkills
      ? preferencesSchema.parse(JSON.parse(savedSkills))
      : undefined;
    if (saved && saved.setup !== choices.setup) {
      throw new Error("The destination belongs to another setup");
    }
    const selected = saved ?? { ...choices, version: 1 as const };
    const directory = await canonicalRoot(home, selected.directory);
    const symlinkDirectories = await Promise.all(
      selected.symlinkDirectories.map((root) => canonicalRoot(home, root)),
    );
    if (
      new Set([directory, ...symlinkDirectories]).size !==
      symlinkDirectories.length + 1
    ) {
      throw new Error("Canonical and link roots must be distinct");
    }
    const preferences = { ...selected, directory, symlinkDirectories };
    // Serialize runs in this deterministic harness process. The published
    // workflow requires exclusivity for the destination across sync runs.
    if (activeRoots.has(directory)) {
      throw new Error("This destination already has a sync in progress");
    }
    activeRoots.add(directory);
    try {
      const manifestPath = join(directory, protocol.manifestName);
      const journalPath = join(directory, protocol.journalName);
      const manifestBytes = await readRegular(manifestPath);
      let stored = manifestBytes
        ? manifestSchema.parse(JSON.parse(manifestBytes.toString()))
        : null;
      if (stored) {
        validateManifest(stored, preferences, endpoint);
      }
      if (!settingsBytes) {
        await mkdir(dirname(settingsPath), { recursive: true });
        await publish(settingsPath, settingsDocument(preferences), false);
      }

      const desired = new Map(
        catalog.entries.map((entry) => [identityOf(catalog, entry), entry]),
      );
      const latest = { [endpoint]: catalog };
      const readBundle = (entry: CatalogEntry) => {
        return protocol.bundle(catalog, entry);
      };

      async function commit(nextManifest: Manifest) {
        if (!unchanged(stored, nextManifest)) {
          const expected = stored;
          await publish(
            manifestPath,
            json(nextManifest),
            expected !== null,
            async () => {
              const current = await readRegular(manifestPath);
              const parsed = current
                ? manifestSchema.parse(JSON.parse(current.toString()))
                : null;
              if (!unchanged(parsed, expected)) {
                throw new Error("The manifest changed before publication");
              }
            },
          );
        }
        stored = nextManifest;
      }

      const pending = await readRegular(journalPath);
      if (pending) {
        const journal = journalSchema.parse(JSON.parse(pending.toString()));
        const [recoveryError] = await tryCatch(async () => {
          verifyJournal(journal, stored, preferences, endpoint);
          await resume(journal, desired.get(journal.identity), readBundle);
          await commit(journal.nextManifest);
          await unlink(journalPath);
        });
        if (recoveryError) {
          report.conflicts.push(`${journalPath}: ${recoveryError.message}`);
          return report;
        }
        reportChange(
          journal.previousManifest?.installed[journal.identity],
          journal.nextManifest.installed[journal.identity],
        );
      }

      const initial: Manifest = {
        version: 1,
        setup: preferences.setup,
        directory,
        endpoints: {},
        installed: {},
      };
      const identities = new Set([
        ...desired.keys(),
        ...Object.keys(stored?.installed ?? {}),
      ]);
      for (const identity of identities) {
        const current = stored ?? initial;
        const previous = current.installed[identity];
        const entry = desired.get(identity);
        const next = entry
          ? layout(preferences, entry.name, entry.revision)
          : undefined;
        const { actions, conflicts } = await plan(current, identity, next);
        if (conflicts.length > 0) {
          report.conflicts.push(...conflicts);
          continue;
        }

        const installed = { ...current.installed };
        if (next) {
          installed[identity] = next;
        } else {
          delete installed[identity];
        }
        const nextManifest = { ...current, endpoints: latest, installed };
        if (actions.length === 0) {
          if (!unchanged(current.installed, installed)) {
            await commit(nextManifest);
          }
          continue;
        }

        const [bundleError, content] = await tryCatch(async () => {
          if (
            entry &&
            actions.some(
              (action) => action.kind === "file" && action.after !== null,
            )
          ) {
            return readBundle(entry);
          }
        });
        if (bundleError) {
          report.bundleFailures.push(`${entry?.name}: ${bundleError.message}`);
          continue;
        }

        const journal = {
          version: 1 as const,
          identity,
          previousManifest: stored,
          nextManifest,
          actions,
        };
        await publish(journalPath, json(journal), false);
        for (const action of actions) {
          await applyAction(action, content);
          afterAction?.(action);
        }
        await commit(nextManifest);
        await unlink(journalPath);
        reportChange(previous, next);
      }
      await commit({ ...(stored ?? initial), endpoints: latest });
      return report;
    } finally {
      activeRoots.delete(directory);
    }
  };
}

async function resume(
  journal: Journal,
  fresh: CatalogEntry | undefined,
  readBundle: (entry: CatalogEntry) => ReturnType<Protocol["bundle"]>,
) {
  const desired = journal.nextManifest.installed[journal.identity];
  if (desired?.name !== fresh?.name || desired?.revision !== fresh?.revision) {
    throw new Error("A fresh catalog does not support the pending update");
  }

  const unapplied: Action[] = [];
  for (const action of journal.actions) {
    const observed = await inspectPath(action.kind, action.path);
    if (observed === action.after) {
      continue;
    }
    if (observed !== action.before) {
      throw new Error(`Pending path has changed: ${action.path}`);
    }
    unapplied.push(action);
  }
  const content =
    fresh &&
    unapplied.some((action) => action.kind === "file" && action.after !== null)
      ? await readBundle(fresh)
      : undefined;
  for (const action of unapplied) {
    await applyAction(action, content);
  }
}
