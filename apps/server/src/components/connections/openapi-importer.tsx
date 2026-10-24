import { useMutation } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import type { QueryOutput } from "../../queries";
import { OpenapiImportForm } from "../forms/openapi-import-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
export function OpenapiImporter({
  connection,
}: {
  connection: QueryOutput["connections"]["list"][number];
}) {
  const importMutation = useMutation(
    mutationOptions.connections.importOpenapi(),
  );
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Import OpenAPI for {connection.name}</DialogTitle>
        <DialogDescription>
          The description uses this Connection's saved target and credential
          profile. No operation is invoked during import.
        </DialogDescription>
      </DialogHeader>
      <OpenapiImportForm
        id="openapi-import"
        defaults={{ document: "" }}
        pending={importMutation.isPending}
        error={importMutation.error?.message}
        onSubmit={({ document }) => {
          importMutation.mutate(
            { id: connection.id, revision: connection.revision, document },
            {
              onSuccess: () => {
                return modals.replaceWithModal("connectionInspector", {
                  id: connection.id,
                });
              },
            },
          );
        }}
      />
      <DialogFooter>
        <Button
          variant="outline"
          disabled={importMutation.isPending}
          onClick={() => {
            return modals.replaceWithModal("connectionInspector", {
              id: connection.id,
            });
          }}
        >
          Cancel
        </Button>
        <Button
          form="openapi-import"
          type="submit"
          disabled={importMutation.isPending}
        >
          {importMutation.isPending ? "Applying…" : "Apply description"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
