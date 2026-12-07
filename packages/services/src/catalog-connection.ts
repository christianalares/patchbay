import { eq } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { type CatalogPin, catalogCandidate } from './catalog-state.js'
import { canonical } from './catalog-validation.js'
import { gmailDefinition } from './provider-definitions/gmail.js'
import { catalogState, connectionCatalog } from './schema.js'

export function connectionCatalogStatus(db: BetterSQLite3Database, id: string) {
  const pin = db
    .select()
    .from(connectionCatalog)
    .where(eq(connectionCatalog.connectionId, id))
    .get()?.snapshot

  if (!pin) {
    return null
  }

  const state = db.select().from(catalogState).get()?.value
  const candidate = state ? catalogCandidate(state, pin).provider : undefined
  const { definition: _definition, definitionJson: _definitionJson, ...applied } = pin

  return {
    applied,
    pending:
      candidate && (candidate.digest !== pin.digest || candidate.status !== 'compatible')
        ? {
            origin: pin.origin,
            providerId: pin.providerId,
            revision: candidate.revision,
            digest: candidate.digest,
            status: candidate.status,
            reason: candidate.reason,
            sourceGeneration: candidate.provenance.sourceGeneration,
          }
        : null,
  }
}

export function workspaceGmailAttachmentUpdate(
  db: BetterSQLite3Database,
  id: string,
  appliedDocument: string,
) {
  const pin = db
    .select()
    .from(connectionCatalog)
    .where(eq(connectionCatalog.connectionId, id))
    .get()?.snapshot

  if (pin?.origin !== 'bundled' || pin.providerId !== 'gmail' || pin.revision !== 1) {
    return null
  }

  const provider = db.select().from(catalogState).get()?.value.bundled.gmail
  const previous = pin.definition.setups.find(({ id }) => id === pin.setupId)
  const next = provider?.definition?.setups.find(({ id }) => id === pin.setupId)

  if (
    !provider?.definition ||
    provider.status !== 'compatible' ||
    provider.revision !== 2 ||
    provider.definitionJson !== canonical(gmailDefinition) ||
    !previous ||
    !next ||
    !('document' in previous.target) ||
    !('document' in next.target) ||
    canonical(previous.authentication) !== canonical(next.authentication)
  ) {
    return null
  }

  const { document: previousDocument, ...previousTarget } = previous.target
  const { document, ...target } = next.target
  if (
    JSON.stringify(previousDocument) !== appliedDocument ||
    canonical(previousTarget) !== canonical(target)
  ) {
    return null
  }

  const snapshot = {
    ...pin,
    definition: provider.definition,
    definitionJson: provider.definitionJson,
    revision: provider.revision,
    digest: provider.digest,
    sourceGeneration: provider.provenance.sourceGeneration,
    provenance: provider.provenance,
  } satisfies CatalogPin

  return { document: JSON.stringify(document), snapshot }
}
