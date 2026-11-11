import type {
  catalogSelectionSchema,
  catalogSourceSchema,
  ProviderDefinition,
} from "@patchbay/contracts";
import type { ValidatedDefinition } from "./catalog-validation.js";
export type CatalogProvider = ValidatedDefinition & {
  status: "compatible" | "quarantined" | "withdrawn";
  acquiredAt: number;
  provenance: {
    kind: "signed" | "owner-local" | "bundled";
    keyIds: string[];
    payloadDigest: string | null;
    sourceGeneration: number;
    release?: string;
    seedDigest?: string;
    parent?: typeof catalogSelectionSchema._output;
  };
};
export type CatalogHistory = {
  origin: string;
  sequence: number;
  payloadDigest: string | null;
  issuedAt: number | null;
  expiresAt: number | null;
  acceptedAt: number | null;
  envelope: string | null;
  trusted: boolean;
  failedCheck: boolean;
  restoredUnverifiedCurrent: boolean;
  providers: Record<string, CatalogProvider>;
};
export type CatalogState = {
  revision: number;
  source: typeof catalogSourceSchema._output | null;
  histories: Record<string, CatalogHistory>;
  local: Record<string, CatalogProvider>;
  bundled: Record<string, CatalogProvider>;
  lastAttemptAt: number | null;
  lastManualAt: number | null;
  nextAttemptAt: number | null;
  lastResult: string | null;
};
export type CatalogPin = typeof catalogSelectionSchema._output & {
  setupId: string;
  definition: ProviderDefinition;
  definitionJson: string;
  account: string;
  resource: string;
  sourceGeneration: number;
  provenance: CatalogProvider["provenance"];
};
export function emptyCatalog(): CatalogState {
  return {
    revision: 0,
    source: null,
    histories: {},
    local: {},
    bundled: {},
    lastAttemptAt: null,
    lastManualAt: null,
    nextAttemptAt: null,
    lastResult: null,
  };
}

export function catalogEntry<T>(entries: Record<string, T>, key: string) {
  return Object.hasOwn(entries, key) ? entries[key] : undefined;
}

export function catalogCandidate(
  state: CatalogState,
  selection: Pick<
    typeof catalogSelectionSchema._output,
    "origin" | "providerId"
  >,
) {
  const remote = Object.entries(state.histories).find(
    ([, source]) => source.origin === selection.origin,
  );
  const providers =
    selection.origin === "local"
      ? state.local
      : selection.origin === "bundled"
        ? state.bundled
        : remote?.[1].providers;
  return {
    remote,
    provider: providers
      ? catalogEntry(providers, selection.providerId)
      : undefined,
  };
}
