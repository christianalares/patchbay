import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { catalogCandidate } from "./catalog-state.js";
import { catalogState, connectionCatalog } from "./schema.js";

export function connectionCatalogStatus(db: BetterSQLite3Database, id: string) {
  const pin = db
    .select()
    .from(connectionCatalog)
    .where(eq(connectionCatalog.connectionId, id))
    .get()?.snapshot;
  if (!pin) {
    return null;
  }
  const state = db.select().from(catalogState).get()?.value;
  const candidate = state ? catalogCandidate(state, pin).provider : undefined;
  const {
    definition: _definition,
    definitionJson: _definitionJson,
    ...applied
  } = pin;
  return {
    applied,
    pending:
      candidate &&
      (candidate.digest !== pin.digest || candidate.status !== "compatible")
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
  };
}
