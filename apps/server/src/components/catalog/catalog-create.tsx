import { useMutation } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import type { QueryOutput } from "../../queries";
import { CatalogCreateForm } from "../forms/catalog-create-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { CatalogGuidance } from "./catalog-guidance";
export function CatalogCreate({
  provider,
  setupId,
}: {
  provider: QueryOutput["catalog"]["browse"]["providers"][number];
  setupId: string;
}) {
  const preview = useMutation(mutationOptions.catalog.createPreview());
  const create = useMutation(mutationOptions.catalog.create());
  const authentication = provider.setups.find(
    (setup) => setup.id === setupId,
  )?.authentication;
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Create from {provider.name}</DialogTitle>
        <DialogDescription>
          Review this immutable revision, exact destination, network and
          account/resource decisions. Account labels are unverified.{" "}
          {authentication === "oauth-code"
            ? "OAuth requires app setup and explicit consent."
            : "Review provider capabilities and content grants before adding this Connection."}
        </DialogDescription>
      </DialogHeader>
      <p className="break-all text-xs">
        {provider.origin} / {provider.providerId} / r{provider.revision}
        <br />
        {provider.digest}
      </p>
      {authentication !== "oauth-code" && (
        <CatalogGuidance
          input={{
            origin: provider.origin,
            providerId: provider.providerId,
            revision: provider.revision,
            digest: provider.digest,
            setupId,
          }}
        />
      )}
      <CatalogCreateForm
        id="catalog-create"
        pending={preview.isPending || create.isPending}
        error={preview.error?.message ?? create.error?.message}
        onSubmit={({ secret, ...input }) => {
          preview.mutate({
            ...input,
            ...(secret ? { secret } : {}),
            origin: provider.origin,
            providerId: provider.providerId,
            revision: provider.revision,
            digest: provider.digest,
            setupId,
          });
        }}
      />
      {preview.data && (
        <section className="space-y-2 rounded border p-3 text-sm">
          <h3>Reviewed creation</h3>
          <p className="break-all">{preview.data.resolved.endpoint}</p>
          <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all text-xs">
            {JSON.stringify(preview.data.resolved, null, 2)}
          </pre>
          <p>Provider reference is untrusted setup data.</p>
          {preview.data.resolved.credential.type === "oauth" &&
            preview.data.guidance.prerequisites.map((item) => {
              return <p key={item.id}>{item.text}</p>;
            })}
          {preview.data.resolved.credential.type === "oauth" &&
            preview.data.guidance.steps.map((item) => {
              return <p key={item.id}>{item.text}</p>;
            })}
        </section>
      )}
      <DialogFooter>
        <Button
          variant="outline"
          onClick={() => modals.popModal()}
          disabled={create.isPending}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          form="catalog-create"
          disabled={preview.isPending || create.isPending}
        >
          Review creation
        </Button>
        {preview.data && (
          <Button
            disabled={create.isPending}
            onClick={() => {
              if (preview.variables && preview.data) {
                create.mutate(
                  {
                    ...preview.variables,
                    confirmation: preview.data.confirmation,
                  },
                  { onSuccess: () => modals.popModal() },
                );
              }
            }}
          >
            Confirm creation
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}
