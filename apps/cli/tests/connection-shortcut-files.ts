import { randomUUID } from "node:crypto";
import { type BigIntStats, constants } from "node:fs";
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
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { tryCatch } from "@patchbay/utils";
import { z } from "zod";
import {
  type Catalog,
  type CatalogEntry,
  catalogSchema,
  digest,
  groupResource,
  hash,
  isHarnessEndpoint,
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
const actionFields = {
  path: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
};
const fileIdentitySchema = z.string().regex(/^\d+:\d+:\d+$/);
const actionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...actionFields, kind: z.literal("link") }),
  z.strictObject({
    ...actionFields,
    kind: z.literal("file"),
    before: digest.nullable(),
    after: digest.nullable(),
    directoryIdentity: fileIdentitySchema.nullable(),
    stage: z
      .strictObject({
        path: z.string(),
        identity: fileIdentitySchema,
      })
      .optional(),
  }),
]);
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
type FileAction = Extract<Action, { kind: "file" }>;
type Journal = z.infer<typeof journalSchema>;
type Client = ReturnType<typeof shortcutClient>;
type Protocol = Awaited<ReturnType<Client["bootstrap"]>>;
type EndpointSetup = {
  clients: readonly Client[];
  inventory: { complete: boolean; urls: readonly string[] };
};
type FreshCatalog = { catalog: Catalog; protocol: Protocol };
type Contribution = {
  entry: CatalogEntry;
  names: Set<string>;
  sources: FreshCatalog[];
};
const activeRoots = new Set<string>();
const unexpected = Symbol("non-managed path");
type Transition =
  | "directory-claimed"
  | "file-staged"
  | "file-removed"
  | "action-applied";
type ObserveTransition = (
  action: Readonly<Action>,
  transition: Transition,
) => void;

function missing(error: Error) {
  return "code" in error && error.code === "ENOENT";
}

async function statPath(path: string) {
  const [error, stat] = await tryCatch(() => lstat(path, { bigint: true }));
  if (error && !missing(error)) {
    throw error;
  }
  return stat;
}

async function readRegularFile(path: string) {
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
    const stat = await file.stat({ bigint: true });
    if (!stat.isFile()) {
      throw new Error(`Expected a regular file at ${path}`);
    }
    const bytes = await file.readFile();
    return { stat, bytes };
  } finally {
    await file.close();
  }
}

async function readRegular(path: string) {
  const file = await readRegularFile(path);
  return file?.bytes;
}

async function inspectLink(path: string) {
  const stat = await statPath(path);
  if (!stat) {
    return null;
  }
  return stat.isSymbolicLink() ? readlink(path) : unexpected;
}

async function inspectBundle(path: string) {
  const directory = dirname(path);
  const stat = await statPath(directory);
  if (!stat) {
    return null;
  }
  if (!stat.isDirectory()) {
    return unexpected;
  }
  const occupants = await readdir(directory);
  if (occupants.length !== 1 || occupants[0] !== "SKILL.md") {
    return unexpected;
  }
  const skill = await statPath(path);
  if (!skill?.isFile()) {
    return unexpected;
  }
  const bytes = await readRegular(path);
  return bytes
    ? { digest: hash(bytes), directoryIdentity: fileIdentity(stat) }
    : unexpected;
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

function settingsDocument(skills: Preferences) {
  return `---\nskills: ${JSON.stringify(skills)}\n---\n`;
}

// The fixture accepts the published block mapping and its own YAML flow form.
// It reads only the skills mapping and leaves the document bytes in place.
function readPreferences(document: string): Preferences {
  const frontmatter = document.match(/^---\n([\s\S]*?)\n---(?:\n|$)/)?.[1];
  const flow = frontmatter?.match(/^skills: (\{.*\})$/m)?.[1];
  if (flow) {
    return preferencesSchema.parse(JSON.parse(flow));
  }
  const block = frontmatter?.match(
    /^skills:[ \t]*\n((?: {2}[^\n]*(?:\n|$))+)/m,
  )?.[1];
  if (!block) {
    throw new Error("Fixture settings require a version 1 skills mapping");
  }
  const fields = Object.fromEntries(
    [...block.matchAll(/^ {2}([a-zA-Z]+):[ \t]*(.*)$/gm)].map(
      ([, key, value]) => {
        return [key, value?.trim()];
      },
    ),
  );
  const links = [...block.matchAll(/^ {4}- (.+)$/gm)].map(([, path]) =>
    path?.trim(),
  );
  if (
    fields.symlinkDirectories !== "[]" &&
    (fields.symlinkDirectories !== "" || links.length === 0)
  ) {
    throw new Error(
      "Expected the fixture's settings to list symlink directories or specify []",
    );
  }
  return preferencesSchema.parse({
    version: fields.version === "1" ? 1 : fields.version,
    setup: fields.setup,
    directory: fields.directory,
    symlinkDirectories: fields.symlinkDirectories === "[]" ? [] : links,
  });
}

function identityOf(catalog: Catalog, entry: CatalogEntry) {
  return `${catalog.installationId}/${entry.connectionId}`;
}

function contributions(
  endpoints: Manifest["endpoints"],
  fresh: ReadonlyMap<string, FreshCatalog>,
) {
  const desired = new Map<string, Contribution>();
  const conflicts = new Set<string>();
  const names = new Map<string, string>();
  for (const [endpoint, catalog] of Object.entries(endpoints)) {
    const source = fresh.get(endpoint);
    for (const entry of catalog.entries) {
      const identity = identityOf(catalog, entry);
      const previous = desired.get(identity);
      if (!previous || (source && previous.sources.length === 0)) {
        desired.set(identity, {
          entry,
          names: new Set([entry.name]),
          sources: source ? [source] : [],
        });
      } else if (source) {
        previous.names.add(entry.name);
        if (
          previous.entry.name !== entry.name ||
          previous.entry.revision !== entry.revision
        ) {
          conflicts.add(identity);
        }
        previous.sources.push(source);
      } else if (previous.sources.length === 0) {
        previous.names.add(entry.name);
      }
    }
  }
  for (const [identity, contribution] of desired) {
    for (const name of contribution.names) {
      const other = names.get(name);
      if (other !== undefined) {
        conflicts.add(identity);
        conflicts.add(other);
      }
      names.set(name, identity);
    }
  }
  return { desired, conflicts };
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
    const bundle = kind === "file" ? await inspectBundle(path) : null;
    const observed =
      kind === "link"
        ? await inspectLink(path)
        : bundle === unexpected
          ? unexpected
          : (bundle?.digest ?? null);
    if (observed !== null && observed !== prior?.state) {
      conflicts.push(path);
    } else if (observed !== (next?.state ?? null)) {
      const states = { path, before: observed, after: next?.state ?? null };
      if (kind === "link") {
        actions.push({ ...states, kind });
      } else if (bundle !== unexpected) {
        actions.push({
          ...states,
          kind,
          directoryIdentity: bundle?.directoryIdentity ?? null,
        });
      }
    }
  }
  return { actions, conflicts };
}

function fileIdentity(stat: BigIntStats) {
  return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
}

function pathChanged(path: string) {
  return new Error(`Pending path has changed: ${path}`);
}

async function regularState(path: string) {
  const file = await readRegularFile(path);
  if (!file) {
    throw pathChanged(path);
  }
  return {
    identity: fileIdentity(file.stat),
    digest: hash(file.bytes),
    size: file.bytes.length,
  };
}

async function inspectFileAction(action: FileAction) {
  const { path, before, after, directoryIdentity, stage } = action;
  const directory = dirname(path);
  const stat = await statPath(directory);
  if (!stat) {
    if (after !== null && (before !== null || directoryIdentity !== null)) {
      throw pathChanged(path);
    }
    return { complete: after === null, file: null, staged: null };
  }
  if (!stat.isDirectory() || fileIdentity(stat) !== directoryIdentity) {
    throw pathChanged(path);
  }

  const names = await readdir(directory);
  if (
    names.some(
      (name) =>
        name !== "SKILL.md" && (!stage || name !== basename(stage.path)),
    )
  ) {
    throw pathChanged(path);
  }
  const file = names.includes("SKILL.md") ? await regularState(path) : null;
  const staged =
    stage && names.includes(basename(stage.path))
      ? await regularState(stage.path)
      : null;
  if (
    staged &&
    (staged.identity !== stage?.identity ||
      (staged.digest !== after && staged.size !== 0))
  ) {
    throw pathChanged(stage?.path ?? path);
  }
  if (file?.digest === after) {
    if (file.identity !== stage?.identity) {
      throw pathChanged(path);
    }
    return { complete: staged === null, file, staged };
  }
  // An empty verified directory can be a claimed target or a pending removal.
  // An empty directory without the journal's filesystem identity failed above.
  if (
    (file ? file.digest !== before : before !== null && after !== null) ||
    (stage && !staged)
  ) {
    throw pathChanged(path);
  }
  return { complete: false, file, staged };
}

async function applyFileAction(
  action: FileAction,
  content: string | undefined,
  persist: () => Promise<void>,
  observe?: ObserveTransition,
) {
  const { path, after } = action;
  const directory = dirname(path);
  let state = await inspectFileAction(action);
  if (state.complete) {
    return;
  }
  if (after === null) {
    if (state.file) {
      await unlink(path);
      observe?.(action, "file-removed");
    }
    const removal = await inspectFileAction(action);
    if (removal.file || removal.complete) {
      throw pathChanged(path);
    }
    await rmdir(directory);
    return;
  }

  if (state.file?.digest !== after) {
    if (content === undefined || hash(content) !== after) {
      throw new Error(`Expected a verified bundle for ${path}`);
    }
    if (action.directoryIdentity === null) {
      await mkdir(directory);
      const claimed = await statPath(directory);
      if (!claimed?.isDirectory()) {
        throw pathChanged(path);
      }
      action.directoryIdentity = fileIdentity(claimed);
      await persist();
      observe?.(action, "directory-claimed");
    }
    if (!action.stage) {
      await inspectFileAction(action);
      const stagedPath = join(directory, `.patchbay-stage-${randomUUID()}`);
      const reserved = await open(stagedPath, "wx", 0o600);
      try {
        const stat = await reserved.stat({ bigint: true });
        action.stage = { path: stagedPath, identity: fileIdentity(stat) };
        await persist();
      } finally {
        await reserved.close();
      }
    }
    const stage = action.stage;
    state = await inspectFileAction(action);
    if (state.staged?.size === 0) {
      const staged = await open(
        stage.path,
        constants.O_WRONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const stat = await staged.stat({ bigint: true });
        if (
          !stat.isFile() ||
          fileIdentity(stat) !== stage.identity ||
          stat.size !== 0n
        ) {
          throw pathChanged(stage.path);
        }
        await staged.writeFile(content);
      } finally {
        await staged.close();
      }
      observe?.(action, "file-staged");
    }
    state = await inspectFileAction(action);
    if (state.staged?.digest !== after) {
      throw pathChanged(stage.path);
    }
    if (state.file === null) {
      await link(stage.path, path);
    } else {
      await rename(stage.path, path);
    }
  }

  const published = await inspectFileAction(action);
  if (published.file?.digest !== after) {
    throw pathChanged(path);
  }
  if (published.staged && action.stage) {
    await unlink(action.stage.path);
  }
}

async function actionComplete(action: Action) {
  if (action.kind === "file") {
    const state = await inspectFileAction(action);
    return state.complete;
  }
  const observed = await inspectLink(action.path);
  if (observed !== action.before && observed !== action.after) {
    throw pathChanged(action.path);
  }
  return observed === action.after;
}

function validateManifest(manifest: Manifest, preferences: Preferences) {
  if (
    manifest.setup !== preferences.setup ||
    manifest.directory !== preferences.directory
  ) {
    throw new Error("The destination belongs to another setup");
  }
  for (const [endpoint, catalog] of Object.entries(manifest.endpoints)) {
    if (isHarnessEndpoint(endpoint)) {
      continue;
    }
    const resource = groupResource(endpoint);
    if (resource.url !== endpoint || resource.groupId !== catalog.groupId) {
      throw new Error(`Invalid endpoint ownership record for ${endpoint}`);
    }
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
) {
  const { previousManifest, nextManifest, identity, actions } = journal;
  validateManifest(nextManifest, preferences);
  if (previousManifest) {
    validateManifest(previousManifest, preferences);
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
    if (
      action.kind === "file" &&
      ((action.before !== null && !action.directoryIdentity) ||
        (action.stage &&
          (action.after === null ||
            !action.directoryIdentity ||
            dirname(action.stage.path) !== dirname(action.path) ||
            !/^\.patchbay-stage-[a-f0-9-]{36}$/.test(
              basename(action.stage.path),
            ))))
    ) {
      throw new Error(`Invalid pending ownership for ${action.path}`);
    }
  }
}

function containedPath(home: string, path: string) {
  const expanded = path.startsWith("~/") ? join(home, path.slice(2)) : path;
  const fromHome = relative(home, expanded);
  if (
    !isAbsolute(expanded) ||
    isAbsolute(fromHome) ||
    fromHome === ".." ||
    fromHome.startsWith(`..${sep}`)
  ) {
    throw new Error("Fixture paths must be inside its isolated home");
  }
  return resolve(expanded);
}

async function containedDirectory(home: string, path: string) {
  const directory = containedPath(home, path);
  let ancestor = home;
  for (const component of relative(home, directory)
    .split(sep)
    .filter(Boolean)) {
    ancestor = join(ancestor, component);
    const stat = await statPath(ancestor);
    if (!stat) {
      break;
    }
    if (!stat.isDirectory()) {
      throw new Error(
        `Expected a regular directory inside the isolated home at ${ancestor}`,
      );
    }
  }
  return directory;
}

export function filesystemShortcutClient(
  homePath: string,
  setup: Client | EndpointSetup,
  choices: Pick<Preferences, "setup" | "directory" | "symlinkDirectories">,
) {
  return async function sync(prompt: string, observe?: ObserveTransition) {
    const report = {
      installed: [] as string[],
      updated: [] as string[],
      removed: [] as string[],
      conflicts: [] as string[],
      bundleFailures: [] as string[],
      unavailable: [] as { endpoint: string; detail: string }[],
      unverifiedRemovals: [] as string[],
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

    const multi = "inventory" in setup;
    const inventory = multi ? setup.inventory : { complete: false, urls: [] };
    const urls = new Set(inventory.urls.map((url) => groupResource(url).url));
    const clients = new Map<string, Client>();
    const aliases = new Map<string, string>();
    for (const client of multi ? setup.clients : [setup]) {
      if (!clients.has(client.endpoint)) {
        clients.set(client.endpoint, client);
      }
      if (client.verifiedAlias) {
        aliases.set(client.verifiedAlias, client.endpoint);
      }
    }
    const configured = new Set([...urls, ...clients.keys()]);
    const complete =
      inventory.complete &&
      [...clients.keys()].every((key) => {
        return isHarnessEndpoint(key) || urls.has(key);
      });
    const fresh = new Map<string, FreshCatalog>();
    for (const endpoint of configured) {
      const client = clients.get(endpoint);
      if (!client) {
        report.unavailable.push({
          endpoint,
          detail: "No callable server for the configured endpoint",
        });
        continue;
      }
      const [error, remote] = await tryCatch(async () => {
        const protocol = await client.bootstrap(prompt);
        const catalog = await protocol.catalog();
        return { protocol, catalog };
      });
      if (error) {
        report.unavailable.push({ endpoint, detail: error.message });
      } else {
        fresh.set(endpoint, remote);
      }
    }
    const first = fresh.values().next().value;
    if (!first) {
      return report;
    }
    const { protocol } = first;
    const home = await realpath(homePath);
    const settingsPath = containedPath(home, protocol.settingsPath);
    if (
      [...fresh.values()].some(({ protocol }) => {
        return (
          protocol.settingsPath !== "~/.config/patchbay/settings.md" ||
          protocol.manifestName !== ".patchbay-shortcuts.json" ||
          protocol.journalName !== ".patchbay-shortcuts.pending.json"
        );
      })
    ) {
      throw new Error("Unexpected advertised local state paths");
    }
    const settingsDirectory = await containedDirectory(
      home,
      dirname(settingsPath),
    );
    const settingsBytes = await readRegular(settingsPath);
    const saved = settingsBytes
      ? readPreferences(settingsBytes.toString())
      : undefined;
    if (saved && saved.setup !== choices.setup) {
      throw new Error("The destination belongs to another setup");
    }
    const selected = saved ?? { ...choices, version: 1 as const };
    const directory = await containedDirectory(home, selected.directory);
    const symlinkDirectories = await Promise.all(
      selected.symlinkDirectories.map((root) => containedDirectory(home, root)),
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
        validateManifest(stored, preferences);
      }
      for (const root of [directory, ...symlinkDirectories]) {
        await mkdir(root, { recursive: true });
      }
      if (!settingsBytes) {
        await mkdir(settingsDirectory, { recursive: true });
        await publish(settingsPath, settingsDocument(preferences), false);
      }

      const retained = new Map<string, Catalog>();
      const savedEndpoints = stored?.endpoints ?? {};
      for (const [endpoint, catalog] of Object.entries(savedEndpoints)) {
        const mapped = aliases.get(endpoint);
        const key =
          mapped && groupResource(mapped).groupId === catalog.groupId
            ? mapped
            : endpoint;
        if (configured.has(key)) {
          if (key === endpoint || !Object.hasOwn(savedEndpoints, key)) {
            retained.set(key, catalog);
          }
        } else if (!complete || isHarnessEndpoint(key)) {
          retained.set(key, catalog);
          report.unverifiedRemovals.push(key);
        }
      }
      for (const [endpoint, { catalog }] of fresh) {
        retained.set(endpoint, catalog);
      }
      const latest = Object.fromEntries(
        [...retained].sort(([left], [right]) => left.localeCompare(right)),
      );
      const { desired, conflicts: catalogConflicts } = contributions(
        latest,
        fresh,
      );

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

      async function replaceJournal(previous: string, updated: string) {
        await publish(journalPath, updated, true, async () => {
          const current = await readRegular(journalPath);
          if (current?.toString() !== previous) {
            throw new Error("The pending journal changed before publication");
          }
        });
      }

      async function applyActions(
        journal: Journal,
        actions: Action[],
        content: string | undefined,
        recorded: string,
      ) {
        let previous = recorded;
        async function persist() {
          const updated = json(journal);
          await replaceJournal(previous, updated);
          previous = updated;
        }

        for (const action of actions) {
          if (action.kind === "file") {
            await applyFileAction(action, content, persist, observe);
          } else {
            const observed = await inspectLink(action.path);
            if (observed !== action.before) {
              throw pathChanged(action.path);
            }
            if (action.after === null) {
              await unlink(action.path);
            } else {
              await symlink(action.after, action.path, "dir");
            }
          }
          observe?.(action, "action-applied");
        }
      }

      const pending = await readRegular(journalPath);
      if (pending) {
        let recorded = pending.toString();
        const [recoveryError, recovery] = await tryCatch(async () => {
          const journal = journalSchema.parse(JSON.parse(recorded));
          verifyJournal(journal, stored, preferences);
          const contribution = desired.get(journal.identity);
          if (
            catalogConflicts.has(journal.identity) ||
            (contribution && contribution.sources.length === 0)
          ) {
            throw new Error(
              "A fresh catalog does not support the pending update",
            );
          }
          const plan = await recoveryPlan(journal, contribution);
          return { journal, ...plan };
        });
        if (recoveryError) {
          report.conflicts.push(`${journalPath}: ${recoveryError.message}`);
          return report;
        }
        const { journal, actions, content } = recovery;
        if (
          unchanged(stored, journal.previousManifest) &&
          !unchanged(journal.nextManifest.endpoints, latest)
        ) {
          // Resume the verified path change with current inventory evidence.
          journal.nextManifest.endpoints = latest;
          const refreshed = json(journal);
          await replaceJournal(recorded, refreshed);
          recorded = refreshed;
        }
        await applyActions(journal, actions, content, recorded);
        await commit(journal.nextManifest);
        await unlink(journalPath);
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
        const contribution = desired.get(identity);
        const entry = contribution?.entry;
        if (catalogConflicts.has(identity)) {
          report.conflicts.push(
            `${identity}: conflicting catalog entries for ${entry?.name}`,
          );
          continue;
        }
        if (contribution && contribution.sources.length === 0) {
          continue;
        }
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
            contribution &&
            actions.some(
              (action) => action.kind === "file" && action.after !== null,
            )
          ) {
            return readBundle(contribution);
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
        const recorded = json(journal);
        await publish(journalPath, recorded, false);
        await applyActions(journal, actions, content, recorded);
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

async function recoveryPlan(
  journal: Journal,
  contribution: Contribution | undefined,
) {
  const desired = journal.nextManifest.installed[journal.identity];
  const fresh = contribution?.entry;
  if (desired?.name !== fresh?.name || desired?.revision !== fresh?.revision) {
    throw new Error("A fresh catalog does not support the pending update");
  }

  const actions: Action[] = [];
  for (const action of journal.actions) {
    if (!(await actionComplete(action))) {
      actions.push(action);
    }
  }
  const content =
    contribution &&
    actions.some((action) => action.kind === "file" && action.after !== null)
      ? await readBundle(contribution)
      : undefined;
  return { actions, content };
}

async function readBundle({ entry, sources }: Contribution) {
  let failure = new Error("No fresh catalog for this bundle");
  for (const { protocol, catalog } of sources) {
    const [error, content] = await tryCatch(() =>
      protocol.bundle(catalog, entry),
    );
    if (!error) {
      return content;
    }
    failure = error;
  }
  throw failure;
}
