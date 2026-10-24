import { useMutation } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import type { QueryOutput } from "../../queries";
import { CatalogSourceForm } from "../forms/catalog-source-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
export function CatalogSource({
  source,
}: {
  source: QueryOutput["catalog"]["browse"]["source"];
}) {
  const preview = useMutation(mutationOptions.catalog.sourcePreview());
  const configure = useMutation(mutationOptions.catalog.configure());
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Catalog source trust</DialogTitle>
        <DialogDescription>
          Obtain the exact URL, catalog identity and public keys independently.
          Source changes retain history and replay floors. Provider URLs receive
          no authority from this configuration.
        </DialogDescription>
      </DialogHeader>
      <CatalogSourceForm
        id="catalog-source"
        defaults={
          source.configuration ?? {
            url: "",
            catalogId: "",
            publicKeys: [""],
            enabled: true,
            development: false,
          }
        }
        pending={preview.isPending || configure.isPending}
        error={preview.error?.message ?? configure.error?.message}
        onSubmit={(value) =>
          preview.mutate({ revision: source.revision, source: value })
        }
      />
      {preview.data && (
        <section className="space-y-2 rounded border p-3 text-xs">
          <p className="break-all">
            {preview.data.source?.url ?? "Remove active source"}
          </p>
          <p>{preview.data.source?.catalogId}</p>
          {preview.data.keyIds.map((key) => {
            return (
              <p className="break-all" key={key}>
                {key}
              </p>
            );
          })}
        </section>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={() => modals.popModal()}>
          Cancel
        </Button>
        <Button
          variant="outline"
          disabled={preview.isPending || configure.isPending}
          onClick={() =>
            preview.mutate({ revision: source.revision, source: null })
          }
        >
          Preview removal
        </Button>
        <Button
          type="submit"
          form="catalog-source"
          disabled={preview.isPending || configure.isPending}
        >
          Review source
        </Button>
        {preview.data && (
          <Button
            disabled={configure.isPending}
            onClick={() => {
              if (preview.data) {
                configure.mutate(
                  {
                    revision: preview.data.revision,
                    source: preview.data.source,
                    confirmation: preview.data.confirmation,
                  },
                  { onSuccess: () => modals.popModal() },
                );
              }
            }}
          >
            Confirm source
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}
