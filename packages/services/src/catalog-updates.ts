import { randomUUID } from "node:crypto";
import {
  catalogUpdateApplySchema,
  catalogUpdateCancelSchema,
  catalogUpdatePrepareSchema,
  catalogUpdatePreviewSchema,
  type connectionSettingsSchema,
} from "@patchbay/contracts";
import { OperationError, tryCatch } from "@patchbay/utils";
import { count, eq, lt } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { CatalogPin } from "./catalog-state.js";
import { canonical, digest } from "./catalog-validation.js";
import type { createConnectionService } from "./connections.js";
import type { OwnerAuthority } from "./owner.js";
import {
  accessGroup,
  accessGroupGrant,
  type connection,
  connectionCatalog,
  connectionTool,
  connectionUpdate,
  toolPolicy,
  upstreamOAuthAttempt,
} from "./schema.js";
import type {
  createUpstreamOAuthService,
  UpstreamOwnerAuthority,
} from "./upstream-oauth.js";
import { upstreamOAuthSecretStore } from "./upstream-oauth-secret.js";

type Selection = typeof catalogUpdatePreviewSchema._output;
type Connections = ReturnType<typeof createConnectionService>;
type Resolved = {
  snapshot: CatalogPin;
  resolved: typeof connectionSettingsSchema._output;
  sourceGeneration: number;
  stale: boolean;
};
type Prepared = Awaited<ReturnType<Connections["prepareUpdate"]>>;
type Attempt = {
  selection: Selection;
  confirmation: string;
  expected: typeof connection.$inferSelect;
  prepared: Prepared | null;
  snapshot: CatalogPin;
  execution: boolean;
  sourceGeneration: number;
};
function conflict() {
  return new OperationError(
    "CONNECTION_UPDATE_CONFLICT",
    "This update expired or the Connection, candidate or authority changed. Refresh the exact diff and prepare again; inspect the applied digest if a success response was lost.",
  );
}
export function createCatalogUpdateService(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  connections: Connections,
  resolve: (authority: OwnerAuthority, input: Selection) => Resolved,
  upstreamOAuth: ReturnType<typeof createUpstreamOAuthService>,
  shutdown: AbortSignal,
) {
  const secrets = upstreamOAuthSecretStore(key, installationId);
  let preparing = 0;
  const binding = (row: typeof connectionUpdate.$inferSelect) => {
    return {
      connectionId: row.connectionId,
      issuer: "catalog-update",
      appId: row.id,
      resource: row.authorityBinding,
      generation: row.connectionRevision,
    };
  };
  function ownerBinding(authority: OwnerAuthority) {
    authority.assert();
    if (!authority.updateBinding) {
      throw new OperationError(
        "UNAUTHORIZED",
        "Use an authenticated online Owner session or Management Credential for provider updates.",
      );
    }
    return authority.updateBinding;
  }
  async function preview(authority: OwnerAuthority, input: unknown) {
    authority.assert();
    const parsed = catalogUpdatePreviewSchema.safeParse(input);
    if (!parsed.success) {
      throw new OperationError(
        "INPUT_INVALID",
        "Select the exact candidate, setup, Connection ID and current Connection revision.",
      );
    }
    const { secret: _secret, ...selection } = parsed.data;
    const current = connections.updateState(
      authority,
      selection.id,
      selection.connectionRevision,
    );
    const applied = db
      .select()
      .from(connectionCatalog)
      .where(eq(connectionCatalog.connectionId, current.id))
      .get()?.snapshot;
    if (!applied) {
      throw new OperationError(
        "CATALOG_INCOMPATIBLE",
        "This Connection has no applied Provider Definition. Use its manual configuration flow.",
      );
    }
    const candidate = resolve(authority, selection);
    const setup = candidate.snapshot.definition.setups.find(
      (s) => s.id === candidate.snapshot.setupId,
    );
    const before = applied.definition.setups.find(
      (s) => s.id === applied.setupId,
    );
    const resolved = candidate.resolved;
    const credentialBinding =
      current.endpoint !== resolved.endpoint ||
      current.network !== resolved.network ||
      current.adapter !== resolved.adapter ||
      current.protocolVersion !== resolved.protocolVersion ||
      current.credentialType !== resolved.credential.type ||
      (current.headerName ?? undefined) !==
        (resolved.credential.type === "header"
          ? resolved.credential.headerName
          : undefined) ||
      current.securityScheme !== resolved.securityScheme ||
      applied.account !== selection.account ||
      applied.resource !== selection.resource ||
      canonical(before?.authentication ?? null) !==
        canonical(setup?.authentication ?? null);
    let execution =
      selection.replaceCredential ||
      credentialBinding ||
      JSON.stringify(before?.target ?? null) !==
        JSON.stringify(setup?.target ?? null) ||
      (!!setup &&
        "document" in setup.target &&
        current.openapiDocument !== JSON.stringify(setup.target.document)) ||
      canonical(current.securitySelections) !==
        canonical(resolved.securitySelections);
    if (
      current.adapter === "openapi" &&
      resolved.adapter === "openapi" &&
      setup &&
      "document" in setup.target &&
      !credentialBinding &&
      !selection.replaceCredential
    ) {
      const openapiUpdateChangesResult = await connections.openapiUpdateChanges(
        authority,
        current,
        resolved,
        JSON.stringify(setup.target.document),
        AbortSignal.any([shutdown, AbortSignal.timeout(10_000)]),
      );
      execution = openapiUpdateChangesResult;
      assertCandidate(
        authority,
        parsed.data,
        current,
        candidate.sourceGeneration,
      );
    }
    const grants = db
      .select({
        groupId: accessGroupGrant.groupId,
        groupName: accessGroup.name,
        mode: accessGroupGrant.mode,
      })
      .from(accessGroupGrant)
      .innerJoin(accessGroup, eq(accessGroup.id, accessGroupGrant.groupId))
      .where(eq(accessGroupGrant.connectionId, current.id))
      .all();
    const tools = db
      .select()
      .from(connectionTool)
      .where(eq(connectionTool.connectionId, current.id))
      .all();
    const approvals = tools.map((tool) => {
      return {
        toolId: tool.id,
        name: tool.name,
        fingerprint: tool.fingerprint,
        classification: tool.ownerClassification,
        policies: db
          .select({
            groupId: toolPolicy.groupId,
            blocked: toolPolicy.blocked,
            selectedFingerprint: toolPolicy.selectedFingerprint,
          })
          .from(toolPolicy)
          .where(eq(toolPolicy.toolId, tool.id))
          .all(),
      };
    });
    const {
      definition: _appliedDefinition,
      definitionJson: _appliedJson,
      ...appliedIdentity
    } = applied;
    const {
      definition: _candidateDefinition,
      definitionJson: _candidateJson,
      ...candidateIdentity
    } = candidate.snapshot;
    const diff = {
      display: {
        current: {
          connectionName: current.name,
          providerName: current.providerName,
          summary: applied.definition.summary,
          documentation: applied.definition.documentation,
        },
        candidate: {
          connectionName: selection.name,
          providerName: candidate.snapshot.definition.name,
          summary: candidate.snapshot.definition.summary,
          documentation: candidate.snapshot.definition.documentation,
        },
      },
      target: {
        current: {
          endpoint: current.endpoint,
          network: current.network,
          protocolVersion: current.protocolVersion,
          adapter: current.adapter,
          allowPlaintextCredentials: current.allowPlaintextCredentials,
          securityScheme: current.securityScheme,
          securitySelections: current.securitySelections,
          setupJson: JSON.stringify(before?.target ?? null),
        },
        candidate: {
          ...resolved,
          credential: resolved.credential,
          setupJson: JSON.stringify(setup?.target ?? null),
        },
      },
      authentication: {
        currentApplied:
          current.credentialType === "oauth"
            ? upstreamOAuth.appliedSetup(current)
            : null,
        currentGrant:
          current.credentialType === "oauth"
            ? (upstreamOAuth.profile(current) ?? null)
            : null,
        current: before?.authentication ?? null,
        candidate: setup?.authentication ?? null,
      },
      account: {
        current: applied.account,
        candidate: selection.account,
        verified: false,
      },
      resource: { current: applied.resource, candidate: selection.resource },
      guidance: {
        current: before?.guidance ?? null,
        candidate: setup?.guidance ?? null,
      },
      provenance: { current: appliedIdentity, candidate: candidateIdentity },
    };
    const { acknowledgeStale: _acknowledgement, ...confirmedSelection } =
      selection;
    const confirmation = digest(
      canonical([
        "patchbay.catalog-update.v1",
        confirmedSelection,
        current.revision,
        current.targetRevision,
        current.credentialGeneration,
        candidate.sourceGeneration,
        candidate.snapshot.digest,
      ]),
    );
    return {
      connectionId: current.id,
      connectionRevision: current.revision,
      applied: appliedIdentity,
      candidate: {
        ...candidateIdentity,
        status: "compatible" as const,
        sourceGeneration: candidate.sourceGeneration,
        stale: candidate.stale,
      },
      resolved: candidate.resolved,
      diff,
      changes: {
        execution,
        credentialBinding,
        approvals: execution
          ? "Selected/allow and Read-only review required; blocks, grants and modes remain"
          : "unchanged",
      },
      grants,
      approvals,
      confirmation,
    };
  }
  function assertAttempt(
    authority: OwnerAuthority,
    id: string,
    attemptId: string,
  ) {
    const authorityBinding = ownerBinding(authority);
    const row = db
      .select()
      .from(connectionUpdate)
      .where(eq(connectionUpdate.id, attemptId))
      .get();
    if (
      !row ||
      row.connectionId !== id ||
      row.authorityBinding !== authorityBinding ||
      row.expiresAt <= Date.now()
    ) {
      throw conflict();
    }
    return row;
  }
  function load(authority: OwnerAuthority, id: string, attemptId: string) {
    const row = assertAttempt(authority, id, attemptId);
    // Only this service creates this validated, authority-bound encrypted payload.
    const attempt = secrets.decrypt(
      `update:${row.id}`,
      binding(row),
      row.encrypted,
    ) as Attempt;
    return { row, attempt };
  }
  function assertCandidate(
    authority: OwnerAuthority,
    selection: Selection,
    expected: typeof connection.$inferSelect,
    sourceGeneration: number,
  ) {
    authority.assert();
    const current = connections.updateState(
      authority,
      selection.id,
      expected.revision,
    );
    const candidate = resolve(authority, selection);
    if (
      current.credentialGeneration !== expected.credentialGeneration ||
      candidate.sourceGeneration !== sourceGeneration
    ) {
      throw conflict();
    }
  }
  return {
    updatePreview: preview,
    updateAttempt(authority: OwnerAuthority, input: unknown) {
      const parsed = catalogUpdateCancelSchema.safeParse(input);
      if (!parsed.success) {
        throw conflict();
      }
      const { row, attempt } = load(
        authority,
        parsed.data.id,
        parsed.data.attemptId,
      );
      const {
        definition: _definition,
        definitionJson: _definitionJson,
        ...candidate
      } = attempt.snapshot;
      return {
        selection: attempt.selection,
        confirmation: attempt.confirmation,
        expiresAt: row.expiresAt,
        candidate,
        connectionRevision: row.connectionRevision,
        state: attempt.prepared
          ? ("prepared" as const)
          : ("authorization-pending" as const),
      };
    },
    async updatePrepare(
      authority: OwnerAuthority,
      input: unknown,
      cancellation?: AbortSignal,
      oauthContext?: {
        authority: UpstreamOwnerAuthority;
        origin: string;
        development: boolean;
      },
    ) {
      if (shutdown.aborted || preparing >= 2) {
        throw new OperationError(
          "SERVER_BUSY",
          "Provider update preparations are busy or stopping. Finish an attempt or retry shortly.",
        );
      }
      preparing += 1;
      try {
        const authorityBinding = ownerBinding(authority);
        const parsed = catalogUpdatePrepareSchema.safeParse(input);
        if (!parsed.success) {
          throw new OperationError(
            "INPUT_INVALID",
            "Preview and confirm the exact update before preparation.",
          );
        }
        const { confirmation, oauthSetup, ...selection } = parsed.data;
        const reviewed = await preview(authority, selection);
        if (confirmation !== reviewed.confirmation) {
          throw conflict();
        }
        const candidate = resolve(authority, selection);
        if (
          !reviewed.changes.credentialBinding &&
          ((selection.secret && !selection.replaceCredential) ||
            (oauthSetup && !selection.replaceCredential))
        ) {
          throw new OperationError(
            "INPUT_INVALID",
            "Explicitly review credential replacement before staging a new credential for this unchanged binding.",
          );
        }
        const expected = connections.updateState(
          authority,
          selection.id,
          selection.connectionRevision,
        );
        const signal = AbortSignal.any([
          shutdown,
          AbortSignal.timeout(10_000),
          ...(cancellation ? [cancellation] : []),
        ]);
        const assertCurrent = () => {
          signal.throwIfAborted();
          assertCandidate(
            authority,
            selection,
            expected,
            candidate.sourceGeneration,
          );
        };
        const setup = candidate.snapshot.definition.setups.find(
          (s) => s.id === selection.setupId,
        );
        const resolved = reviewed.resolved;
        const needsOAuth =
          resolved.credential.type === "oauth" &&
          (reviewed.changes.credentialBinding || !!oauthSetup);
        let prepared: Prepared | null = null;
        if (!needsOAuth) {
          prepared = await connections.prepareUpdate(
            authority,
            expected,
            {
              ...resolved,
              credential: {
                ...resolved.credential,
                ...(selection.secret ? { secret: selection.secret } : {}),
              },
            },
            setup && "document" in setup.target
              ? JSON.stringify(setup.target.document)
              : null,
            reviewed.changes.execution || !!selection.secret,
            reviewed.changes.credentialBinding,
            signal,
            assertCurrent,
          );
        }
        if (
          needsOAuth &&
          (!oauthSetup ||
            !oauthContext ||
            setup?.authentication.type !== "oauth-code")
        ) {
          throw new OperationError(
            "CONNECTION_REAUTH_REQUIRED",
            "Open this update in the Owner browser and supply fresh app setup for the exact candidate before authorization. The working grant remains applied.",
          );
        }
        if (
          needsOAuth &&
          oauthSetup &&
          setup?.authentication.type === "oauth-code"
        ) {
          const proposed = setup.authentication.setup;
          const {
            authorizationEndpoint,
            tokenEndpoint,
            registrationEndpoint,
            metadataEndpoint,
            ...expectedAuth
          } = proposed;
          const {
            clientId: _clientId,
            clientSecret: _clientSecret,
            metadataEndpoint: selectedMetadata,
            resourceMetadataEndpoint: _resourceMetadata,
            guidance: _guidance,
            authorizationEndpoint: authorization,
            tokenEndpoint: token,
            registrationEndpoint: registration,
            ...chosen
          } = oauthSetup;
          if (
            canonical(expectedAuth) !== canonical(chosen) ||
            (metadataEndpoint !== undefined &&
              selectedMetadata?.url !== metadataEndpoint) ||
            authorization.url !== authorizationEndpoint ||
            token.url !== tokenEndpoint ||
            registration?.url !== registrationEndpoint
          ) {
            throw new OperationError(
              "UPSTREAM_OAUTH_INVALID",
              "App setup must match the exact candidate issuer, endpoints, method, resource, scopes and parameters. Choose network authority independently for every destination.",
            );
          }
          oauthSetup.guidance = { ...setup.guidance, alternativeId: setup.id };
        }
        assertCurrent();
        const row = {
          id: randomUUID(),
          connectionId: expected.id,
          connectionRevision: expected.revision,
          authorityBinding,
          expiresAt: Date.now() + 600_000,
          encrypted: "",
        };
        const { secret: _secret, ...publicSelection } = selection;
        const attempt: Attempt = {
          selection: publicSelection,
          confirmation,
          expected,
          prepared,
          snapshot: candidate.snapshot,
          execution:
            reviewed.changes.execution || (prepared?.replaceCredential ?? true),
          sourceGeneration: candidate.sourceGeneration,
        };
        row.encrypted = secrets.encrypt(
          `update:${row.id}`,
          binding(row),
          attempt,
        );
        db.transaction(() => {
          assertCurrent();
          db.delete(connectionUpdate)
            .where(lt(connectionUpdate.expiresAt, Date.now()))
            .run();
          if (
            (db.select({ total: count() }).from(connectionUpdate).get()
              ?.total ?? 0) >= 32
          ) {
            throw new OperationError(
              "SERVER_BUSY",
              "Finish or cancel a pending provider update before preparing another.",
            );
          }
          db.insert(connectionUpdate).values(row).run();
        });
        let authorization:
          | Awaited<ReturnType<typeof upstreamOAuth.stageUpdate>>
          | undefined;
        if (needsOAuth && oauthSetup && oauthContext) {
          const [stageError, stagedAuthorization] = await tryCatch(() => {
            return upstreamOAuth.stageUpdate(
              oauthContext.authority,
              oauthContext.origin,
              oauthContext.development,
              {
                ...expected,
                ...resolved,
                credentialType: "oauth",
                headerName: null,
              },
              oauthSetup,
              row.id,
              () => {
                assertCurrent();
                assertAttempt(authority, row.connectionId, row.id);
              },
            );
          });
          if (stageError) {
            db.delete(connectionUpdate)
              .where(eq(connectionUpdate.id, row.id))
              .run();
            throw stageError;
          }
          authorization = stagedAuthorization;
        }
        return {
          ...(authorization
            ? {
                authorization: authorization.receipt,
                oauth: authorization.publicSetup,
                flowProof: authorization.flowProof,
              }
            : {}),
          attemptId: row.id,
          connectionId: row.connectionId,
          connectionRevision: row.connectionRevision,
          confirmation,
          expiresAt: row.expiresAt,
          state: authorization
            ? ("authorization-pending" as const)
            : ("prepared" as const),
          tools: (prepared?.tools ?? []).map((t) => {
            return {
              name: t.name,
              available: t.available,
              reason: t.reason,
            };
          }),
          credential:
            !prepared || prepared.replaceCredential
              ? "fresh replacement staged"
              : "retain current unchanged binding",
        };
      } finally {
        preparing -= 1;
      }
    },
    async updateApply(
      authority: OwnerAuthority,
      input: unknown,
      oauthContext?: {
        authority: UpstreamOwnerAuthority;
        flowBindings: ReadonlyMap<string, readonly string[]>;
      },
    ) {
      const parsed = catalogUpdateApplySchema.safeParse(input);
      if (!parsed.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Confirm the exact prepared update and unverified account decision.",
        );
      }
      const data = parsed.data;
      const { attempt } = load(authority, data.id, data.attemptId);
      const assertCurrent = () => {
        assertAttempt(authority, data.id, data.attemptId);
        if (
          data.connectionRevision !== attempt.expected.revision ||
          data.confirmation !== attempt.confirmation
        ) {
          throw conflict();
        }
        assertCandidate(
          authority,
          { ...attempt.selection, acknowledgeStale: data.acknowledgeStale },
          attempt.expected,
          attempt.sourceGeneration,
        );
      };
      assertCurrent();
      let prepared = attempt.prepared;
      let staged:
        | Awaited<ReturnType<typeof upstreamOAuth.stagedUpdate>>
        | undefined;
      if (!prepared) {
        if (!oauthContext || !data.oauthAttemptId) {
          throw new OperationError(
            "CONNECTION_REAUTH_REQUIRED",
            "Finish the candidate authorization in its initiating Owner browser, then confirm this update.",
          );
        }
        staged = await upstreamOAuth.stagedUpdate(
          oauthContext.authority,
          oauthContext.flowBindings,
          data.attemptId,
          data.oauthAttemptId,
          attempt.expected,
        );
        const candidate = resolve(authority, {
          ...attempt.selection,
          acknowledgeStale: data.acknowledgeStale,
        });
        const setup = candidate.snapshot.definition.setups.find(
          (s) => s.id === candidate.snapshot.setupId,
        );
        prepared = await connections.prepareUpdate(
          authority,
          attempt.expected,
          candidate.resolved,
          setup && "document" in setup.target
            ? JSON.stringify(setup.target.document)
            : null,
          true,
          true,
          AbortSignal.any([shutdown, AbortSignal.timeout(10_000)]),
          assertCurrent,
          staged,
        );
      }
      await connections.validateUpdate(
        prepared.saved,
        AbortSignal.any([shutdown, AbortSignal.timeout(10_000)]),
      );
      assertCurrent();
      staged?.assertCurrent();
      return connections.publishUpdate(
        authority,
        attempt.expected,
        prepared,
        attempt.snapshot,
        attempt.execution,
        () => {
          assertCurrent();
          staged?.assertCurrent();
        },
        () => {
          staged?.publish();
          db.delete(connectionUpdate)
            .where(eq(connectionUpdate.connectionId, data.id))
            .run();
        },
      );
    },
    updateCancel(authority: OwnerAuthority, input: unknown) {
      const parsed = catalogUpdateCancelSchema.safeParse(input);
      if (!parsed.success) {
        throw conflict();
      }
      load(authority, parsed.data.id, parsed.data.attemptId);
      db.transaction(() => {
        db.delete(connectionUpdate)
          .where(eq(connectionUpdate.id, parsed.data.attemptId))
          .run();
        db.delete(upstreamOAuthAttempt)
          .where(
            eq(upstreamOAuthAttempt.catalogUpdateId, parsed.data.attemptId),
          )
          .run();
      });
      return { cancelled: true as const };
    },
  };
}
