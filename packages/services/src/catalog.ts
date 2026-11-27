import { createHmac, randomInt, randomUUID } from "node:crypto";
import {
  catalogCreateSchema,
  catalogCreateWriteSchema,
  catalogForkSchema,
  catalogGuidanceSchema,
  catalogLocalWithdrawSchema,
  catalogLocalWriteSchema,
  catalogOAuthPublicSetup,
  type catalogSelectionSchema,
  catalogSourcePreviewSchema,
  catalogSourceWriteSchema,
  restoreCatalogReviewSchema,
} from "@patchbay/contracts";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { BackupFence } from "./backup-fence.js";
import { fetchCatalog, validateCatalogUrl } from "./catalog-fetch.js";
import { compileCatalogGuidance } from "./catalog-guidance.js";
import { catalogSeed } from "./catalog-seed.js";
import {
  type CatalogHistory,
  type CatalogProvider,
  catalogCandidate,
  catalogEntry,
  emptyCatalog,
} from "./catalog-state.js";
import { createCatalogUpdateService } from "./catalog-updates.js";
import {
  canonical,
  digest,
  pinnedKeys,
  type ValidatedDefinition,
  type VerifiedCatalog,
} from "./catalog-validation.js";
import {
  assertConnectionAuthority,
  type ConnectionAuthority,
  connectionWorkspaceId,
} from "./connection-authority.js";
import type { createOwnerService, OwnerAuthority } from "./owner.js";
import {
  restoreCatalogPending,
  restoreReport,
  updateRestoreReport,
} from "./restore-repairs.js";
import { catalogState, connectionCatalog } from "./schema.js";
import { sharedWorkspaceOrganizationId } from "./shared-connection-credentials.js";
import { runBoundedPreparation } from "./tool-preparation.js";
import { assertWorkspaceConnectionNetwork } from "./workspace-connection-network.js";

function failure(
  code = "CATALOG_UNTRUSTED",
  message = "Catalog data could not be verified. Check the pinned source, key fingerprints, freshness and supported profiles; the previous cache remains available.",
) {
  return new OperationError(code, message);
}
async function catalogJob<T>(work: unknown, signal: AbortSignal): Promise<T> {
  const result = await runBoundedPreparation({ catalog: work }, signal);
  if (!result || typeof result !== "object" || "catalogError" in result) {
    throw failure();
  }
  // Only our bounded worker produces this protocol; untrusted bytes are parsed inside it.
  return result as T;
}
function publicProvider(provider: CatalogProvider) {
  const { definition, definitionJson, ...details } = provider;
  return {
    ...details,
    name: definition?.name ?? provider.providerId,
    summary: definition?.summary ?? "",
    documentation: definition?.documentation ?? [],
    definitionJson: definition ? definitionJson : null,
    setups:
      definition?.setups.map((setup) => {
        return {
          id: setup.id,
          profile: setup.profile,
          authentication: setup.authentication.type,
          prerequisites: setup.guidance.prerequisites.map((step) => step.text),
          endpoint:
            "url" in setup.target ? setup.target.url : setup.target.baseUrl,
        };
      }) ?? [],
  };
}
export function createCatalogService(
  db: BetterSQLite3Database,
  development: boolean,
  key: Buffer,
  installationId: string,
  connections: ReturnType<
    typeof import("./connections.js").createConnectionService
  >,
  upstreamOAuth: ReturnType<
    typeof import("./upstream-oauth.js").createUpstreamOAuthService
  >,
  work: BackupFence,
  owner: ReturnType<typeof createOwnerService>,
) {
  let state = db.select().from(catalogState).get()?.value ?? emptyCatalog();
  let running: Promise<{ result: string; sequence: number }> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const shutdown = new AbortController();
  function write(next: typeof state) {
    work.assertWritable();

    db.insert(catalogState)
      .values({ singleton: 1, value: next })
      .onConflictDoUpdate({
        target: catalogState.singleton,
        set: { value: next },
      })
      .run();
    state = next;
  }
  function history() {
    return state.source
      ? catalogEntry(state.histories, state.source.catalogId)
      : undefined;
  }
  function stale(catalog: CatalogHistory) {
    return (
      catalog.sequence > 0 &&
      (catalog.failedCheck ||
        !catalog.expiresAt ||
        catalog.expiresAt <= Date.now())
    );
  }
  function sourcePreview(authority: OwnerAuthority, input: unknown) {
    authority.assert();
    const parsed = catalogSourcePreviewSchema.safeParse(input);
    if (!parsed.success) {
      throw failure(
        "INPUT_INVALID",
        "Supply the current configuration revision, exact source URL/catalog identity and one or two DER-SPKI Ed25519 public keys encoded as unpadded base64url.",
      );
    }
    if (parsed.data.revision !== state.revision) {
      throw failure(
        "CATALOG_SOURCE_CHANGED",
        "Source configuration changed. Preview current settings again.",
      );
    }
    const { source } = parsed.data;
    const keyIds = source
      ? pinnedKeys(source.publicKeys).map(({ keyId }) => keyId)
      : [];
    if (source) {
      validateCatalogUrl(source.url, source.development, development);
    }
    return {
      ...parsed.data,
      keyIds,
      confirmation: digest(
        canonical(["patchbay.catalog-source.v1", parsed.data]),
      ),
    };
  }
  function schedule() {
    clearTimeout(timer);
    if (
      work.isPaused() ||
      shutdown.signal.aborted ||
      !state.source?.enabled ||
      history()?.restoredUnverifiedCurrent ||
      restoreCatalogPending(db)
    ) {
      return;
    }
    const delay = Math.max(0, (state.nextAttemptAt ?? Date.now()) - Date.now());
    timer = setTimeout(
      async () => {
        const [error] = await tryCatch(() => refresh(undefined, false));
        if (error) {
          // The refresh operation records its safe failure and schedules the next check.
          return;
        }
      },
      Math.min(delay, 2_147_483_647),
    );
    timer.unref();
  }
  async function refresh(
    authority?: OwnerAuthority,
    manual = true,
    cancellation?: AbortSignal,
  ) {
    return work.run(async () => {
      authority?.assert();
      if (!state.source) {
        throw failure(
          "CATALOG_UNCONFIGURED",
          "Configure an explicitly trusted catalog source before refreshing.",
        );
      }
      const repair = restoreReport(db)?.catalog;
      const reviewedRestore =
        manual &&
        repair?.state === "refresh-required" &&
        repair.reviewedRevision === state.revision;
      if (
        !state.source.enabled ||
        ((history()?.restoredUnverifiedCurrent ||
          (repair && !["unconfigured", "repaired"].includes(repair.state))) &&
          !reviewedRestore)
      ) {
        throw failure(
          "CATALOG_UNTRUSTED",
          "Review and enable this source before ingestion. Restored source trust requires fresh verification.",
        );
      }
      if (running) {
        return running;
      }
      const now = Date.now();
      const acceptedClock = history()?.acceptedAt;
      const clockFailure =
        acceptedClock !== null &&
        acceptedClock !== undefined &&
        now < acceptedClock - 300_000
          ? failure(
              "CATALOG_CLOCK",
              "The local clock is behind the last acceptance. Repair the clock; replay history has been retained.",
            )
          : null;
      if (manual && clockFailure) {
        throw clockFailure;
      }
      if (
        manual &&
        state.lastManualAt !== null &&
        now - state.lastManualAt < 60_000
      ) {
        throw failure(
          "CATALOG_RATE_LIMITED",
          "Manual refresh is limited to once per minute. Read current status before retrying.",
        );
      }
      const source = state.source;
      const generation = state.revision;
      const prior = history();
      if (!prior) {
        throw failure();
      }
      write({
        ...state,
        lastAttemptAt: now,
        lastManualAt: manual ? now : state.lastManualAt,
        nextAttemptAt: now + 6 * 60 * 60_000 + randomInt(300_001),
        lastResult: "running",
      });
      const controller = new AbortController();
      const budget = setTimeout(() => controller.abort(), 30_000);
      const signal = AbortSignal.any([
        controller.signal,
        shutdown.signal,
        ...(cancellation ? [cancellation] : []),
      ]);
      const attempt = async () => {
        try {
          if (clockFailure) {
            throw clockFailure;
          }
          const downloaded = await fetchCatalog(
            source.url,
            source.development,
            development,
            signal,
          );
          const envelope = downloaded ?? prior.envelope;
          if (!envelope) {
            throw failure();
          }
          const snapshot = await catalogJob<VerifiedCatalog>(
            { kind: "snapshot", envelope, publicKeys: source.publicKeys },
            signal,
          );
          const acceptedAt = Date.now();
          const issuedAt = Date.parse(snapshot.issuedAt);
          const expiresAt = Date.parse(snapshot.expiresAt);
          if (snapshot.catalogId !== source.catalogId) {
            throw failure();
          }
          if (
            prior.acceptedAt !== null &&
            acceptedAt < prior.acceptedAt - 300_000
          ) {
            throw failure(
              "CATALOG_CLOCK",
              "The local clock is behind the last acceptance. Repair the clock; replay history has been retained.",
            );
          }
          if (
            issuedAt > acceptedAt + 300_000 ||
            expiresAt <= acceptedAt ||
            expiresAt <= issuedAt ||
            expiresAt - issuedAt > 7 * 86400_000 ||
            (prior.issuedAt !== null && issuedAt < prior.issuedAt)
          ) {
            throw failure(
              "CATALOG_STALE",
              "New catalog data is expired or has invalid timestamps. Repair the source or local clock; cached choices remain available with acknowledgement.",
            );
          }
          if (snapshot.sequence < prior.sequence) {
            throw failure(
              "CATALOG_ROLLBACK",
              "The source sequence is older than retained history. A corrected greater sequence is required.",
            );
          }
          if (
            snapshot.sequence === prior.sequence &&
            snapshot.payloadDigest !== prior.payloadDigest
          ) {
            throw failure(
              "CATALOG_EQUIVOCATION",
              "The source reused a sequence with different bytes. A corrected greater sequence is required.",
            );
          }
          const providers: Record<string, CatalogProvider> = {
            ...prior.providers,
          };
          const seen = new Set<string>();
          for (const value of snapshot.definitions) {
            const received = await catalogJob<ValidatedDefinition>(
              { kind: "definition", value },
              signal,
            );
            const floor = catalogEntry(prior.providers, received.providerId);
            if (
              floor &&
              (received.revision < floor.revision ||
                (received.revision === floor.revision &&
                  (received.digest !== floor.digest ||
                    floor.status === "withdrawn")))
            ) {
              throw failure(
                "CATALOG_ROLLBACK",
                "A Provider revision was rolled back, changed or reused after withdrawal. Publish a greater revision.",
              );
            }
            providers[received.providerId] = {
              ...received,
              status: received.definition ? "compatible" : "quarantined",
              acquiredAt: acceptedAt,
              provenance: {
                kind: "signed",
                keyIds: snapshot.keyIds,
                payloadDigest: snapshot.payloadDigest,
                sourceGeneration: generation,
              },
            };
            seen.add(received.providerId);
          }
          for (const tombstone of snapshot.tombstones) {
            const floor = catalogEntry(prior.providers, tombstone.providerId);
            const tombstoneDigest = tombstone.digest;
            if (
              floor &&
              (tombstone.revision < floor.revision ||
                (tombstone.revision === floor.revision &&
                  tombstoneDigest !== floor.digest))
            ) {
              throw failure(
                "CATALOG_ROLLBACK",
                "A withdrawal must advance the Provider revision.",
              );
            }
            providers[tombstone.providerId] = {
              ...tombstone,
              digest: tombstoneDigest,
              definitionJson: "",
              definition: null,
              status: "withdrawn",
              acquiredAt: acceptedAt,
              provenance: {
                kind: "signed",
                keyIds: snapshot.keyIds,
                payloadDigest: snapshot.payloadDigest,
                sourceGeneration: generation,
              },
            };
            seen.add(tombstone.providerId);
          }
          for (const [id, provider] of Object.entries(providers)) {
            if (!seen.has(id)) {
              providers[id] = {
                ...provider,
                definition: null,
                status: "withdrawn",
                reason: "Omitted from the current full snapshot.",
              };
            }
          }
          signal.throwIfAborted();
          authority?.assert();
          if (
            state.revision !== generation ||
            state.source?.catalogId !== source.catalogId ||
            history()?.sequence !== prior.sequence ||
            history()?.payloadDigest !== prior.payloadDigest
          ) {
            throw failure(
              "CATALOG_SOURCE_CHANGED",
              "Source changed during refresh. Read current status and refresh explicitly.",
            );
          }
          const currentRepair = restoreReport(db)?.catalog;
          if (
            reviewedRestore &&
            (currentRepair?.state !== "refresh-required" ||
              currentRepair.reviewedRevision !== state.revision)
          ) {
            throw failure("CATALOG_SOURCE_CHANGED");
          }
          if (
            currentRepair &&
            (snapshot.sequence < currentRepair.minimumSequence ||
              [...snapshot.definitions, ...snapshot.tombstones].some(
                (entry) => {
                  return (
                    typeof entry === "object" &&
                    entry !== null &&
                    "providerId" in entry &&
                    typeof entry.providerId === "string" &&
                    "revision" in entry &&
                    typeof entry.revision === "number" &&
                    entry.revision <
                      (currentRepair.providerFloors[entry.providerId] ?? 0)
                  );
                },
              ))
          ) {
            throw failure(
              "CATALOG_ROLLBACK",
              "This snapshot is below independently supplied recovery floors. Retain the floors and publish a greater current-key snapshot.",
            );
          }
          const nextHistory: CatalogHistory = {
            ...prior,
            sequence: snapshot.sequence,
            payloadDigest: snapshot.payloadDigest,
            issuedAt,
            expiresAt,
            acceptedAt,
            envelope,
            providers,
            trusted: true,
            failedCheck: false,
            restoredUnverifiedCurrent: false,
          };
          const result =
            snapshot.sequence === prior.sequence ? "unchanged" : "accepted";
          write({
            ...state,
            histories: { ...state.histories, [source.catalogId]: nextHistory },
            lastResult: result,
          });
          if (reviewedRestore) {
            updateRestoreReport(db, (report) => {
              report.catalog.state = "repaired";
            });
          }
          return { result, sequence: snapshot.sequence };
        } catch (error) {
          const safe =
            isOperationError(error) &&
            (error.code.startsWith("CATALOG_") ||
              ["UNAUTHORIZED", "FORBIDDEN", "SETUP_REQUIRED"].includes(
                error.code,
              ))
              ? error
              : failure();
          if (state.revision === generation && !shutdown.signal.aborted) {
            const current = history();
            write({
              ...state,
              lastResult: safe.code,
              histories: current
                ? {
                    ...state.histories,
                    [source.catalogId]: { ...current, failedCheck: true },
                  }
                : state.histories,
            });
          }
          throw safe;
        } finally {
          clearTimeout(budget);
          controller.abort();
          running = null;
          schedule();
        }
      };
      running = Promise.resolve().then(attempt);
      return running;
    });
  }
  function select(
    input: typeof catalogSelectionSchema._output,
    acknowledgeStale: boolean,
  ) {
    const { remote, provider } = catalogCandidate(state, input);
    if (
      !provider?.definition ||
      provider.status !== "compatible" ||
      provider.revision !== input.revision ||
      provider.digest !== input.digest
    ) {
      throw failure(
        "CATALOG_INCOMPATIBLE",
        "The selected revision is unavailable or changed. Browse current compatible definitions.",
      );
    }
    if (
      remote &&
      (!remote[1].trusted ||
        remote[1].restoredUnverifiedCurrent ||
        restoreCatalogPending(db) ||
        state.source?.catalogId !== remote[0] ||
        !state.source.enabled)
    ) {
      throw failure(
        "CATALOG_UNTRUSTED",
        "This source revision is historical or no longer trusted for new setup.",
      );
    }
    const isStale = !!remote && stale(remote[1]);
    if (isStale && !acknowledgeStale) {
      throw failure(
        "CATALOG_STALE",
        "The cached revision is stale. Explicitly acknowledge this revision before creating a Connection.",
      );
    }
    return { provider, stale: isStale };
  }
  function createPreview(authority: ConnectionAuthority, input: unknown) {
    assertConnectionAuthority(authority);
    const parsed = catalogCreateSchema.safeParse(input);
    if (!parsed.success) {
      throw failure(
        "INPUT_INVALID",
        "Choose an exact catalog revision/setup, Connection name, network permission and account/resource decisions.",
      );
    }
    const { secret, ...selection } = parsed.data;
    const { provider, stale } = select(selection, selection.acknowledgeStale);
    const definition = provider.definition;
    const setup = definition?.setups.find(
      (setup) => setup.id === selection.setupId,
    );
    if (!definition || !setup) {
      throw failure(
        "CATALOG_INCOMPATIBLE",
        "Choose a complete supported setup alternative.",
      );
    }
    const auth = setup.authentication;
    const teamControl = selection.teamControl;
    const workspaceId = connectionWorkspaceId(authority);
    if (
      teamControl &&
      (!workspaceId ||
        !sharedWorkspaceOrganizationId(db, workspaceId) ||
        (auth.type !== "bearer" && auth.type !== "header-key") ||
        teamControl.resource !== selection.resource ||
        !secret)
    ) {
      throw failure(
        "INPUT_INVALID",
        "Confirm team control for the selected resource and supply its static credential.",
      );
    }
    const resolved = {
      name: selection.name,
      providerName: definition.name,
      adapter:
        setup.profile === "mcp-http-v1"
          ? ("remote-mcp" as const)
          : ("openapi" as const),
      endpoint: "url" in setup.target ? setup.target.url : setup.target.baseUrl,
      protocolVersion:
        "url" in setup.target
          ? setup.target.protocolVersion
          : ("2026-07-28" as const),
      securityScheme:
        "securityScheme" in setup.target ? setup.target.securityScheme : "",
      securitySelections:
        "securitySelections" in setup.target
          ? setup.target.securitySelections
          : {},
      network: selection.network,
      allowPlaintextCredentials: selection.allowPlaintextCredentials,
      credential:
        auth.type === "header-key"
          ? { type: "header" as const, headerName: auth.headerName }
          : {
              type: auth.type === "oauth-code" ? ("oauth" as const) : auth.type,
            },
      oauth: catalogOAuthPublicSetup(setup),
      account: selection.account,
      resource: selection.resource,
    };
    assertWorkspaceConnectionNetwork(
      connectionWorkspaceId(authority),
      resolved,
    );
    return {
      selection,
      resolved,
      guidance: setup.guidance,
      provenance: provider.provenance,
      sourceGeneration: state.revision,
      stale,
      confirmation: digest(
        canonical([
          "patchbay.catalog-create.v1",
          ...(workspaceId ? [workspaceId] : []),
          selection,
          resolved,
          state.revision,
          ...(teamControl && secret
            ? [
                createHmac("sha256", key)
                  .update(
                    canonical(["patchbay.catalog-team-credential.v1", secret]),
                  )
                  .digest("hex"),
              ]
            : []),
        ]),
      ),
    };
  }
  function availableProviders() {
    return [
      ...Object.values(state.bundled).map((provider) => {
        return {
          ...publicProvider(provider),
          origin: "bundled",
          available: provider.status === "compatible",
          stale: false,
        };
      }),
      ...Object.values(state.local).map((provider) => {
        return {
          ...publicProvider(provider),
          origin: "local",
          available: provider.status === "compatible",
          stale: false,
        };
      }),
      ...Object.entries(state.histories).flatMap(([catalogId, catalog]) => {
        return Object.values(catalog.providers).map((provider) => {
          return {
            ...publicProvider(provider),
            origin: catalog.origin,
            catalogId,
            stale: stale(catalog),
            available:
              state.source?.catalogId === catalogId &&
              state.source.enabled &&
              catalog.trusted &&
              !catalog.restoredUnverifiedCurrent,
          };
        });
      }),
    ];
  }

  const updates = createCatalogUpdateService(
    db,
    key,
    installationId,
    connections,
    (authority, input) => {
      const {
        id: _id,
        connectionRevision: _revision,
        replaceCredential: _replacement,
        ...selection
      } = input;
      const reviewed = createPreview(authority, selection);
      const { provider } = select(selection, selection.acknowledgeStale);
      if (!provider.definition) {
        throw failure("CATALOG_INCOMPATIBLE");
      }
      const {
        oauth: _oauth,
        account: _account,
        resource: _resource,
        ...resolved
      } = reviewed.resolved;
      return {
        resolved,
        stale: reviewed.stale,
        sourceGeneration: reviewed.sourceGeneration,
        snapshot: {
          origin: selection.origin,
          providerId: selection.providerId,
          revision: selection.revision,
          digest: selection.digest,
          setupId: selection.setupId,
          account: selection.account,
          resource: selection.resource,
          definition: provider.definition,
          definitionJson: provider.definitionJson,
          sourceGeneration: reviewed.sourceGeneration,
          provenance: provider.provenance,
        },
      };
    },
    upstreamOAuth,
    shutdown.signal,
    work,
  );
  work.onResume(schedule);
  return {
    async reviewRestore(
      authority: OwnerAuthority,
      input: unknown,
      peer: string,
    ) {
      return work.run(async () => {
        const checked = restoreCatalogReviewSchema.safeParse(input);
        if (!checked.success) {
          throw failure(
            "INPUT_INVALID",
            "Independently confirm the exact source, key fingerprints, retained/higher floors and unknown post-backup revocation uncertainty.",
          );
        }
        const parsed = checked.data;
        const proof = await owner.verifyCurrentPassword(
          parsed.currentPassword,
          peer,
          authority,
        );
        proof.assert();
        if (
          parsed.revision !== state.revision ||
          canonical(parsed.source) !== canonical(state.source) ||
          canonical([...parsed.keyIds].sort()) !==
            canonical(
              pinnedKeys(parsed.source.publicKeys)
                .map((entry) => entry.keyId)
                .sort(),
            )
        ) {
          throw failure("CATALOG_SOURCE_CHANGED");
        }
        updateRestoreReport(db, (report) => {
          const catalogId = parsed.source.catalogId;
          const retained = report.catalog.retainedFloors[catalogId] ?? {
            minimumSequence: 0,
            providerFloors: {},
          };
          report.catalog.minimumSequence = retained.minimumSequence;
          report.catalog.providerFloors = { ...retained.providerFloors };
          report.catalog.source = parsed.source;
          report.catalog.keyIds = parsed.keyIds;
          report.catalog.state = "refresh-required";
          report.catalog.reviewedRevision = state.revision;
          report.catalog.minimumSequence = Math.max(
            report.catalog.minimumSequence,
            parsed.minimumSequence,
            history()?.sequence ?? 0,
          );
          for (const [id, floor] of Object.entries(parsed.providerFloors)) {
            report.catalog.providerFloors[id] = Math.max(
              report.catalog.providerFloors[id] ?? 0,
              floor,
              history()?.providers[id]?.revision ?? 0,
            );
          }
          report.catalog.retainedFloors[catalogId] = {
            minimumSequence: report.catalog.minimumSequence,
            providerFloors: { ...report.catalog.providerFloors },
          };
        });
        return { reviewed: true, required: "fresh-current-key-refresh" };
      });
    },
    ...updates,
    async initialize() {
      const signal = AbortSignal.any([
        shutdown.signal,
        AbortSignal.timeout(30_000),
      ]);
      // Reuse only results validated during this initialization, never persisted
      // compatibility flags. Identical cached and release definitions need one job.
      const validatedDefinitions = new Map<string, ValidatedDefinition>();
      const revalidate = async (providers: Record<string, CatalogProvider>) => {
        const checked = { ...providers };
        for (const [id, provider] of Object.entries(providers)) {
          if (!provider.definitionJson || provider.status === "withdrawn") {
            continue;
          }
          const [error, received] = await tryCatch(async () => {
            const cached = validatedDefinitions.get(provider.definitionJson);
            if (cached) {
              return cached;
            }
            const received = await catalogJob<ValidatedDefinition>(
              { kind: "definition", document: provider.definitionJson },
              signal,
            );
            validatedDefinitions.set(provider.definitionJson, received);
            return received;
          });
          checked[id] = error
            ? {
                ...provider,
                definition: null,
                status: "quarantined",
                reason:
                  "Cached compatibility could not be verified under this runtime. Refresh or upgrade before new setup.",
              }
            : {
                ...provider,
                ...received,
                digest: provider.digest,
                status: received.definition ? "compatible" : "quarantined",
              };
        }
        return checked;
      };
      const local = await revalidate(state.local);
      const bundled = await revalidate(state.bundled);
      const histories = { ...state.histories };
      for (const [id, history] of Object.entries(histories)) {
        const providers = await revalidate(history.providers);
        histories[id] = {
          ...history,
          providers,
        };
      }
      const [seedError, seed] = await tryCatch(() => {
        return catalogJob<{ digest: string }>(
          { kind: "seedDigest", value: catalogSeed.definitions },
          signal,
        );
      });
      for (const value of seedError ? [] : catalogSeed.definitions) {
        const [entryError, received] = await tryCatch(() => {
          const cached = validatedDefinitions.get(canonical(value));
          return (
            cached ??
            catalogJob<ValidatedDefinition>(
              { kind: "definition", value },
              signal,
            )
          );
        });
        if (entryError || !seed) {
          continue;
        }
        const prior = bundled[received.providerId];
        if (
          !received.definition ||
          (prior &&
            (received.revision < prior.revision ||
              (received.revision === prior.revision &&
                received.digest !== prior.digest)))
        ) {
          continue;
        }
        bundled[received.providerId] = {
          ...received,
          status: "compatible",
          acquiredAt: Date.now(),
          provenance: {
            kind: "bundled",
            keyIds: [],
            payloadDigest: null,
            sourceGeneration: 0,
            release: catalogSeed.release,
            seedDigest: seed.digest,
          },
        };
      }
      if (state.lastResult === "running" && state.source) {
        const interrupted = catalogEntry(histories, state.source.catalogId);
        if (interrupted) {
          histories[state.source.catalogId] = {
            ...interrupted,
            failedCheck: true,
          };
        }
      }
      const checked = {
        ...state,
        local,
        bundled,
        histories,
        lastResult:
          state.lastResult === "running" ? "interrupted" : state.lastResult,
      };
      if (JSON.stringify(checked) !== JSON.stringify(state)) {
        write(checked);
      }
    },
    providerOptions(authority: ConnectionAuthority) {
      assertConnectionAuthority(authority, "read");
      return { providers: availableProviders() };
    },
    browse(authority: OwnerAuthority) {
      authority.assert();
      const current = history();
      return {
        source: {
          state: !state.source
            ? "unconfigured"
            : current?.restoredUnverifiedCurrent
              ? "restored-unverified-current"
              : !state.source.enabled
                ? "disabled"
                : "configured",
          revision: state.revision,
          configuration: state.source,
          keyIds: state.source
            ? pinnedKeys(state.source.publicKeys).map(({ keyId }) => keyId)
            : [],
          origin: current?.origin ?? null,
          nextAttemptAt: state.source?.enabled ? state.nextAttemptAt : null,
          lastAttemptAt: state.lastAttemptAt,
          lastResult: state.lastResult,
          sequence: current?.sequence ?? null,
          verifiedAt: current?.acceptedAt ?? null,
          expiresAt: current?.expiresAt ?? null,
          stale: current ? stale(current) : false,
          trusted: current?.trusted ?? false,
          running: running !== null,
        },
        providers: availableProviders(),
      };
    },
    async importLocal(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        authority.assert();
        const parsed = catalogLocalWriteSchema.safeParse(input);
        if (
          !parsed.success ||
          Buffer.byteLength(parsed.data.document) > 8 * 1024 * 1024
        ) {
          throw failure(
            "INPUT_INVALID",
            "Import a complete strict JSON definition under 8 MiB and the current local revision when editing.",
          );
        }
        const id = parsed.data.providerId ?? randomUUID();
        const prior = state.local[id];
        if (parsed.data.providerId && !prior) {
          throw failure(
            "CATALOG_SOURCE_CHANGED",
            "Only an existing installation-generated local Provider identity can be edited. Import without a Provider ID to create a new one.",
          );
        }
        if ((prior?.revision ?? 0) !== parsed.data.revision) {
          throw failure(
            "CATALOG_SOURCE_CHANGED",
            "The local definition changed. Browse and edit its current revision.",
          );
        }
        const received = await catalogJob<ValidatedDefinition>(
          {
            kind: "definition",
            document: parsed.data.document,
            localId: id,
            localRevision: (prior?.revision ?? 0) + 1,
          },
          AbortSignal.any([shutdown.signal, AbortSignal.timeout(30_000)]),
        );
        if (!received.definition) {
          throw failure("CATALOG_INCOMPATIBLE", received.reason ?? undefined);
        }
        authority.assert();
        if ((state.local[id]?.revision ?? 0) !== parsed.data.revision) {
          throw failure("CATALOG_SOURCE_CHANGED");
        }
        const provider: CatalogProvider = {
          ...received,
          status: "compatible",
          acquiredAt: Date.now(),
          provenance: {
            kind: "owner-local",
            keyIds: [],
            payloadDigest: null,
            sourceGeneration: 0,
            ...(prior?.provenance.parent
              ? { parent: prior.provenance.parent }
              : {}),
          },
        };
        write({ ...state, local: { ...state.local, [id]: provider } });
        return { ...publicProvider(provider), origin: "local" };
      });
    },
    async fork(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        authority.assert();
        const parsed = catalogForkSchema.safeParse(input);
        if (!parsed.success) {
          throw failure("INPUT_INVALID");
        }
        const { provider } = select(parsed.data, false);
        const id = randomUUID();
        const received = await catalogJob<ValidatedDefinition>(
          {
            kind: "definition",
            document: provider.definitionJson,
            localId: id,
            localRevision: 1,
          },
          AbortSignal.any([shutdown.signal, AbortSignal.timeout(30_000)]),
        );
        if (!received.definition) {
          throw failure("CATALOG_INCOMPATIBLE");
        }
        authority.assert();
        select(parsed.data, false);
        const local: CatalogProvider = {
          ...received,
          status: "compatible",
          acquiredAt: Date.now(),
          provenance: {
            kind: "owner-local",
            keyIds: [],
            payloadDigest: null,
            sourceGeneration: 0,
            parent: parsed.data,
          },
        };
        write({ ...state, local: { ...state.local, [id]: local } });
        return { ...publicProvider(local), origin: "local" };
      });
    },
    withdrawLocal(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = catalogLocalWithdrawSchema.safeParse(input);
      if (!parsed.success) {
        throw failure("INPUT_INVALID");
      }
      const provider = state.local[parsed.data.providerId];
      if (!provider || provider.revision !== parsed.data.revision) {
        throw failure("CATALOG_SOURCE_CHANGED");
      }
      const withdrawn = {
        ...provider,
        definition: null,
        revision: provider.revision + 1,
        status: "withdrawn" as const,
        reason:
          "Withdrawn by the Owner; applied Connections retain their snapshots.",
      };
      write({
        ...state,
        local: { ...state.local, [parsed.data.providerId]: withdrawn },
      });
      return {
        origin: "local",
        providerId: parsed.data.providerId,
        revision: withdrawn.revision,
        status: withdrawn.status,
      };
    },
    sourcePreview,
    guidance(authority: ConnectionAuthority, origin: string, input: unknown) {
      assertConnectionAuthority(authority);
      const parsed = catalogGuidanceSchema.safeParse(input);
      if (!parsed.success) {
        throw failure(
          "INPUT_INVALID",
          "Choose a saved Connection or exact Provider revision and setup.",
        );
      }
      const selection = parsed.data;
      const pin =
        "id" in selection
          ? db
              .select()
              .from(connectionCatalog)
              .where(eq(connectionCatalog.connectionId, selection.id))
              .get()?.snapshot
          : null;
      if ("id" in selection) {
        connections.inspect(authority, selection.id);
      }
      const provider =
        "id" in selection ? null : select(selection, true).provider;
      const definition = pin?.definition ?? provider?.definition;
      const setupId = "id" in selection ? pin?.setupId : selection.setupId;
      const setup = definition?.setups.find((entry) => entry.id === setupId);
      const provenance = pin ?? ("id" in selection ? null : selection);
      if (
        !definition ||
        !setup ||
        !provenance ||
        setup.authentication.type === "oauth-code"
      ) {
        throw failure(
          "CATALOG_INCOMPATIBLE",
          "Choose an applied or selected static credential recipe. OAuth apps use the existing OAuth guidance flow.",
        );
      }
      return compileCatalogGuidance({
        mode: "id" in selection ? "applied-connection" : "catalog-preview",
        origin,
        provider: definition.name,
        provenance: {
          origin: provenance.origin,
          providerId: provenance.providerId,
          revision: provenance.revision,
          digest: provenance.digest,
        },
        setup,
      });
    },
    createPreview,
    async create(authority: ConnectionAuthority, input: unknown) {
      return work.run(async () => {
        const parsed = catalogCreateWriteSchema.safeParse(input);
        if (!parsed.success) {
          throw failure(
            "INPUT_INVALID",
            "Preview and confirm the exact catalog creation settings.",
          );
        }
        const { confirmation, ...settings } = parsed.data;
        const preview = createPreview(authority, settings);
        if (confirmation !== preview.confirmation) {
          throw failure(
            "CATALOG_SOURCE_CHANGED",
            "Creation differs from the reviewed revision. Preview it again.",
          );
        }
        const { provider } = select(settings, settings.acknowledgeStale);
        if (!provider.definition) {
          throw failure("CATALOG_INCOMPATIBLE");
        }
        const setup = provider.definition.setups.find(
          (setup) => setup.id === settings.setupId,
        );
        if (!setup) {
          throw failure("CATALOG_INCOMPATIBLE");
        }
        const {
          oauth: _oauth,
          account: _account,
          resource: _resource,
          ...resolved
        } = preview.resolved;
        const credential =
          resolved.credential.type === "none" ||
          resolved.credential.type === "oauth"
            ? resolved.credential
            : {
                ...resolved.credential,
                secret: settings.secret,
                ...(settings.teamControl
                  ? { teamControl: settings.teamControl }
                  : {}),
              };
        const snapshot = {
          origin: settings.origin,
          providerId: settings.providerId,
          revision: settings.revision,
          digest: settings.digest,
          setupId: settings.setupId,
          definition: provider.definition,
          definitionJson: provider.definitionJson,
          account: settings.account,
          resource: settings.resource,
          sourceGeneration: preview.sourceGeneration,
          provenance: provider.provenance,
        };
        return connections.createPinned(
          authority,
          { ...resolved, credential },
          snapshot,
          "document" in setup.target
            ? JSON.stringify(setup.target.document)
            : null,
          () => {
            if (state.revision !== preview.sourceGeneration) {
              throw failure("CATALOG_SOURCE_CHANGED");
            }
            select(settings, settings.acknowledgeStale);
          },
        );
      });
    },
    async configure(authority: OwnerAuthority, input: unknown) {
      return work.run(async () => {
        const parsed = catalogSourceWriteSchema.safeParse(input);
        if (!parsed.success) {
          throw failure(
            "INPUT_INVALID",
            "Preview the exact source configuration before committing it.",
          );
        }
        const preview = sourcePreview(authority, {
          revision: parsed.data.revision,
          source: parsed.data.source,
        });
        if (preview.confirmation !== parsed.data.confirmation) {
          throw failure(
            "CATALOG_SOURCE_CHANGED",
            "The confirmed source differs from the preview. Preview it again.",
          );
        }
        const source = parsed.data.source;
        const observed = source
          ? catalogEntry(state.histories, source.catalogId)
          : undefined;
        let reviewed = observed;
        if (source) {
          const existing = observed;
          let trusted = false;
          if (existing?.envelope) {
            const [error] = await tryCatch(() => {
              return catalogJob(
                {
                  kind: "snapshot",
                  envelope: existing.envelope,
                  publicKeys: source.publicKeys,
                },
                AbortSignal.any([shutdown.signal, AbortSignal.timeout(30_000)]),
              );
            });
            trusted = !error;
          }
          reviewed = existing
            ? { ...existing, trusted }
            : {
                origin: randomUUID(),
                sequence: 0,
                payloadDigest: null,
                issuedAt: null,
                expiresAt: null,
                acceptedAt: null,
                envelope: null,
                providers: {},
                trusted: false,
                failedCheck: false,
                restoredUnverifiedCurrent: false,
              };
        }
        authority.assert();
        if (
          state.revision !== parsed.data.revision ||
          (source &&
            (catalogEntry(state.histories, source.catalogId)?.sequence !==
              observed?.sequence ||
              catalogEntry(state.histories, source.catalogId)?.payloadDigest !==
                observed?.payloadDigest))
        ) {
          throw failure("CATALOG_SOURCE_CHANGED");
        }
        write({
          ...state,
          revision: state.revision + 1,
          source,
          histories:
            source && reviewed
              ? {
                  ...state.histories,
                  [source.catalogId]: {
                    ...reviewed,
                    restoredUnverifiedCurrent:
                      reviewed.restoredUnverifiedCurrent ||
                      restoreCatalogPending(db),
                  },
                }
              : state.histories,
          nextAttemptAt: source?.enabled
            ? (state.nextAttemptAt ??
              Date.now() + 6 * 60 * 60_000 + randomInt(300_001))
            : state.nextAttemptAt,
        });
        updateRestoreReport(db, (report) => {
          if (!["unconfigured", "repaired"].includes(report.catalog.state)) {
            const floors = source
              ? report.catalog.retainedFloors[source.catalogId]
              : undefined;
            report.catalog.state = source
              ? "restored-unverified-current"
              : "unconfigured";
            report.catalog.reviewedRevision = null;
            report.catalog.source = source;
            report.catalog.keyIds = preview.keyIds;
            report.catalog.minimumSequence = floors?.minimumSequence ?? 0;
            report.catalog.providerFloors = floors?.providerFloors ?? {};
          }
        });
        schedule();
        return {
          revision: state.revision,
          origin: history()?.origin ?? null,
          keyIds: preview.keyIds,
        };
      });
    },
    refresh(authority: OwnerAuthority, cancellation?: AbortSignal) {
      return work.run(async () => {
        return refresh(authority, true, cancellation);
      });
    },
    start() {
      if (state.source?.enabled && !history()?.restoredUnverifiedCurrent) {
        if (state.nextAttemptAt === null) {
          write({ ...state, nextAttemptAt: Date.now() });
        }
        schedule();
      }
    },
    stop() {
      clearTimeout(timer);
      shutdown.abort();
    },
  };
}
