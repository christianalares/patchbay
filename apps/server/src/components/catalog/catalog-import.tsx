import { useMutation } from "@tanstack/react-query";
import { type MutationInput, mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import { CatalogImportForm } from "../forms/catalog-import-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
export function CatalogImport({
  editing,
}: {
  editing: MutationInput["catalog"]["withdraw"] | null;
}) {
  const providerId = editing?.providerId;
  const revision = editing?.revision;
  const imported = useMutation(mutationOptions.catalog.importLocal());
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {providerId ? "Edit local definition" : "Import local definition"}
        </DialogTitle>
        <DialogDescription>
          Import a complete strict JSON snapshot under 8 MiB. Definitions supply
          no credentials, grants or new runtime capabilities. Local identities
          remain separate from source entries.
        </DialogDescription>
      </DialogHeader>
      <CatalogImportForm
        id="catalog-import"
        pending={imported.isPending}
        error={imported.error?.message}
        onSubmit={(input) => {
          return imported.mutate(
            { ...input, ...(providerId ? { providerId, revision } : {}) },
            { onSuccess: () => modals.popModal() },
          );
        }}
      />
      <DialogFooter>
        <Button variant="outline" onClick={() => modals.popModal()}>
          Cancel
        </Button>
        <Button
          type="submit"
          form="catalog-import"
          disabled={imported.isPending}
        >
          Import definition
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
