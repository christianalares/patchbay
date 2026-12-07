import type { ArchivedWorkspaceConnectionEvidence } from '@patchbay/contracts'
import { restoreOAuthValue } from './restore-credentials.js'
import type { connection, WorkspaceCredentialProvenance } from './schema.js'
import { grantSchema } from './upstream-oauth-profile.js'

function attestedResource(provenance: WorkspaceCredentialProvenance | null | undefined) {
  return provenance?.authority === 'team' ? provenance.attestation.resource : undefined
}

export function archiveWorkspaceConnectionEvidence(key: Buffer, installationId: string) {
  return (
    saved: typeof connection.$inferSelect,
  ): ArchivedWorkspaceConnectionEvidence | undefined => {
    if (!saved.workspaceId) {
      return undefined
    }

    const primary = saved.workspaceCredentialProvenance?.provider
    const binding = saved.oauthBinding
    const oauth =
      binding && saved.credentialType === 'oauth' && saved.encryptedCredential
        ? grantSchema.parse(
            restoreOAuthValue(
              key,
              installationId,
              'grant',
              {
                ...binding,
                connectionId: saved.id,
                generation: saved.credentialGeneration,
              },
              saved.encryptedCredential,
            ),
          ).providerIdentity
        : undefined
    const providerBindings = [
      {
        scopeId: null,
        label: 'Primary',
        issuer: primary?.issuer ?? binding?.issuer,
        resource: primary?.resource || oauth?.resource || binding?.resource,
        subject: primary?.subject ?? oauth?.subject,
        attestedResource: attestedResource(saved.workspaceCredentialProvenance),
      },
      ...saved.credentialScopes.map(({ id, label, provenance }) => {
        return {
          scopeId: id,
          label,
          ...provenance?.provider,
          attestedResource: attestedResource(provenance),
        }
      }),
    ].flatMap(({ scopeId, label, resource, issuer, subject, attestedResource }) => {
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
        : []
    })

    return {
      workspaceId: saved.workspaceId,
      providerBindings,
    }
  }
}
