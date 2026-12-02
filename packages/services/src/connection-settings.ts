import { randomUUID } from 'node:crypto'
import { connectionSettingsSchema, isReservedUpstreamHeader } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import type { connectionCatalogStatus } from './catalog-connection.js'
import type { connectionSecretStore } from './connection-secret.js'
import type { restoreConnectionRepair } from './restore-repairs.js'
import type { connection } from './schema.js'
import { validateSlackWorkspace } from './slack-session.js'
import { validateTarget } from './upstream-target.js'
import { assertWorkspaceConnectionNetwork } from './workspace-connection-network.js'

export function connectionSettings(saved: typeof connection.$inferSelect) {
  return connectionSettingsSchema.parse({
    adapter: saved.adapter,
    securityScheme: saved.securityScheme,
    securitySelections: saved.securitySelections,
    name: saved.name,
    providerName: saved.providerName,
    endpoint: saved.endpoint,
    network: saved.network,
    allowPlaintextCredentials: saved.allowPlaintextCredentials,
    protocolVersion: saved.protocolVersion,
    credential: {
      type: saved.credentialType,
      ...(saved.headerName
        ? {
            headerName: saved.headerName,
          }
        : {}),
    },
  })
}
export function configureConnection(
  input: unknown,
  secrets: ReturnType<typeof connectionSecretStore>,
  shortcut: (name: string, id: string) => string,
  existing?: typeof connection.$inferSelect,
  workspaceId: string | null = existing?.workspaceId ?? null,
  slackImport = false,
  slackDevelopment = false,
) {
  const parsed = connectionSettingsSchema.safeParse(input)

  if (!parsed.success) {
    throw inputInvalid()
  }

  const settings = parsed.data
  assertWorkspaceConnectionNetwork(workspaceId, settings)
  const credential = settings.credential

  if ((settings.adapter === 'slack-browser') !== (credential.type === 'slack-session')) {
    throw inputInvalid()
  }

  if (settings.adapter === 'slack-browser') {
    if (credential.type !== 'slack-session') {
      throw inputInvalid()
    }

    validateSlackWorkspace(settings, slackDevelopment)

    if (
      !slackImport &&
      (!existing ||
        credential.secret !== undefined ||
        existing.endpoint !== settings.endpoint ||
        existing.adapter !== settings.adapter ||
        existing.network !== settings.network ||
        existing.protocolVersion !== settings.protocolVersion ||
        existing.allowPlaintextCredentials !== settings.allowPlaintextCredentials ||
        existing.securityScheme !== settings.securityScheme ||
        JSON.stringify(existing.securitySelections) !== JSON.stringify(settings.securitySelections))
    ) {
      throw new OperationError(
        'SLACK_IMPORT_REQUIRED',
        'Use the SlackCLI workspace import to connect or reconnect Slack. The imported workspace and user are verified before saving.',
      )
    }
  }
  validateTarget(settings, credential.type !== 'none')

  if (credential.type === 'header' && isReservedUpstreamHeader(credential.headerName)) {
    throw new OperationError('INPUT_INVALID', 'Choose a fixed non-reserved API key header name.')
  }

  const headerName = credential.type === 'header' ? credential.headerName : null
  const bindingChanged =
    existing &&
    (existing.adapter !== settings.adapter ||
      existing.securityScheme !== settings.securityScheme ||
      existing.endpoint !== settings.endpoint ||
      existing.network !== settings.network ||
      existing.protocolVersion !== settings.protocolVersion ||
      existing.credentialType !== credential.type ||
      existing.headerName !== headerName)
  const replacing =
    credential.type !== 'none' && credential.type !== 'oauth' && credential.secret !== undefined

  if (
    credential.type !== 'none' &&
    credential.type !== 'oauth' &&
    !replacing &&
    (!existing?.encryptedCredential || bindingChanged)
  ) {
    throw new OperationError(
      'CREDENTIAL_REQUIRED',
      'Supply a credential for the selected endpoint, protocol and header. Leave it blank only to retain an unchanged saved binding.',
    )
  }

  const credentialChanged =
    !!bindingChanged ||
    replacing ||
    (existing?.credentialType !== undefined && existing.credentialType !== credential.type)
  const targetChanged =
    credentialChanged ||
    JSON.stringify(existing?.securitySelections ?? {}) !==
      JSON.stringify(settings.securitySelections)
  const id = existing?.id ?? randomUUID()
  const shortcutName = shortcut(settings.name, id)
  const saved: typeof connection.$inferSelect = {
    id,
    workspaceId,
    workspaceCredentialPaused: existing?.workspaceCredentialPaused ?? false,
    workspaceCredentialProvenance: credentialChanged
      ? null
      : (existing?.workspaceCredentialProvenance ?? null),
    sourceIdentity: existing?.sourceIdentity ?? null,
    credentialScopes: existing?.credentialScopes ?? [],
    openapiDocument: existing?.adapter === settings.adapter ? existing.openapiDocument : null,
    adapter: settings.adapter,
    securityScheme: settings.securityScheme,
    securitySelections: settings.securitySelections,
    name: settings.name,
    shortcutName,
    providerName: settings.providerName,
    endpoint: settings.endpoint,
    network: settings.network,
    allowPlaintextCredentials: settings.allowPlaintextCredentials,
    protocolVersion: settings.protocolVersion,
    credentialType: credential.type,
    headerName,
    credentialStatus:
      credentialChanged || !existing
        ? credential.type === 'oauth'
          ? 'reauth-required'
          : 'ready'
        : existing.credentialStatus,
    encryptedCredential:
      credential.type === 'none' ||
      (credential.type === 'oauth' && existing?.credentialType !== 'oauth')
        ? null
        : (existing?.encryptedCredential ?? null),
    credentialRevision:
      (existing?.credentialRevision ?? 0) + (credentialChanged || !existing ? 1 : 0),
    oauthBinding: existing?.oauthBinding ?? null,
    oauthRefreshPending: existing?.oauthRefreshPending ?? false,
    credentialGeneration:
      (existing?.credentialGeneration ?? 0) + (existing ? (credentialChanged ? 1 : 0) : 1),
    revision: (existing?.revision ?? 0) + 1,
    targetRevision: (existing?.targetRevision ?? 0) + (existing ? (targetChanged ? 1 : 0) : 1),
  }
  if (
    credential.type !== 'none' &&
    credential.type !== 'oauth' &&
    credential.secret !== undefined
  ) {
    saved.encryptedCredential = secrets.encrypt(saved, credential.secret)
  }

  return {
    saved,
    settings,
    targetChanged,
  }
}
export function connectionSummary(
  saved: typeof connection.$inferSelect,
  state: {
    catalog: ReturnType<typeof connectionCatalogStatus>
    bundledProviderId?: string | undefined
    paused: boolean
    restoreState: NonNullable<ReturnType<typeof restoreConnectionRepair>>['state'] | null
  },
) {
  const { credential, ...settings } = connectionSettings(saved)

  return {
    ...settings,
    catalog: state.catalog,
    bundledProviderId:
      state.catalog?.applied.origin === 'bundled'
        ? state.catalog.applied.providerId
        : (state.bundledProviderId ?? null),
    sourceIdentity: saved.sourceIdentity,
    paused: state.paused,
    credentialScopes: saved.credentialScopes.map(
      ({ encryptedCredential: _encrypted, provenance: _provenance, ...scope }) => {
        return {
          ...scope,
          configured: true,
        }
      },
    ),
    id: saved.id,
    ...(saved.workspaceId
      ? {
          workspaceId: saved.workspaceId,
          restoreState: state.restoreState,
        }
      : {}),
    revision: saved.revision,
    credential: {
      type: credential.type,
      headerName: saved.headerName,
      configured: saved.encryptedCredential !== null,
      status: saved.credentialStatus,
    },
  }
}
export function inputInvalid() {
  return new OperationError(
    'INPUT_INVALID',
    'Enter valid Connection settings, a supported protocol revision and a fixed credential profile.',
  )
}
