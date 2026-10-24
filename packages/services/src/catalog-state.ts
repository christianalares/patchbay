import type {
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
    parent?: {
      origin: string;
      providerId: string;
      revision: number;
      digest: string;
    };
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
export type CatalogPin = {
  origin: string;
  providerId: string;
  revision: number;
  digest: string;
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
