import type { ArchivedWorkspaceConnectionEvidence } from "@patchbay/contracts";
import { asc, eq, isNotNull } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { restoreOAuthValue } from "./restore-credentials.js";
import {
  bot,
  botConnectionGrant,
  type connection,
  type WorkspaceCredentialProvenance,
  workspace,
} from "./schema.js";
import { grantSchema } from "./upstream-oauth-profile.js";

function attestedResource(
  provenance: WorkspaceCredentialProvenance | null | undefined,
) {
  return provenance?.authority === "team"
    ? provenance.attestation.resource
    : undefined;
}

export function archiveWorkspaceConnectionEvidence(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
) {
  const personalWorkspaces = new Set(
    db
      .select({ id: workspace.id })
      .from(workspace)
      .where(isNotNull(workspace.personalOwnerId))
      .all()
      .map(({ id }) => id),
  );
  const grants = new Map<
    string,
    NonNullable<ArchivedWorkspaceConnectionEvidence["personalBotGrants"]>
  >();
  for (const { connectionId, ...grant } of db
    .select({
      connectionId: botConnectionGrant.connectionId,
      id: bot.id,
      name: bot.name,
      mode: botConnectionGrant.mode,
      selections: botConnectionGrant.selections,
    })
    .from(botConnectionGrant)
    .innerJoin(bot, eq(bot.id, botConnectionGrant.botId))
    .innerJoin(workspace, eq(bot.workspaceId, workspace.id))
    .where(isNotNull(workspace.personalOwnerId))
    .orderBy(asc(bot.id))
    .all()) {
    const saved = grants.get(connectionId) ?? [];
    saved.push(grant);
    grants.set(connectionId, saved);
  }
  return (
    saved: typeof connection.$inferSelect,
  ): ArchivedWorkspaceConnectionEvidence | undefined => {
    if (!saved.workspaceId) {
      return undefined;
    }
    const primary = saved.workspaceCredentialProvenance?.provider;
    const binding = saved.oauthBinding;
    const oauth =
      binding && saved.credentialType === "oauth" && saved.encryptedCredential
        ? grantSchema.parse(
            restoreOAuthValue(
              key,
              installationId,
              "grant",
              {
                ...binding,
                connectionId: saved.id,
                generation: saved.credentialGeneration,
              },
              saved.encryptedCredential,
            ),
          ).providerIdentity
        : undefined;
    const providerBindings = [
      {
        scopeId: null,
        label: "Primary",
        issuer: primary?.issuer ?? binding?.issuer,
        resource: primary?.resource || oauth?.resource || binding?.resource,
        subject: primary?.subject ?? oauth?.subject,
        attestedResource: attestedResource(saved.workspaceCredentialProvenance),
      },
      ...saved.credentialScopes.map(({ id, label, provenance }) => ({
        scopeId: id,
        label,
        ...provenance?.provider,
        attestedResource: attestedResource(provenance),
      })),
    ].flatMap(
      ({ scopeId, label, resource, issuer, subject, attestedResource }) => {
        return issuer || resource || subject || attestedResource
          ? [
              {
                scopeId,
                label,
                ...(issuer ? { issuer } : {}),
                ...(resource ? { resource } : {}),
                ...(subject ? { subject } : {}),
                ...(attestedResource ? { attestedResource } : {}),
              },
            ]
          : [];
      },
    );
    return {
      workspaceId: saved.workspaceId,
      providerBindings,
      ...(personalWorkspaces.has(saved.workspaceId)
        ? { personalBotGrants: grants.get(saved.id) ?? [] }
        : {}),
    };
  };
}
