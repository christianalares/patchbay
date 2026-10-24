import { useMutation } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import type { QueryOutput } from "../../queries";
import { OpenapiSecurityForm } from "../forms/openapi-security-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
export function OpenapiSecurityEditor({
  connection,
  operationKey,
}: {
  connection: QueryOutput["connections"]["list"][number];
  operationKey: string;
}) {
  const editMutation = useMutation(mutationOptions.connections.edit());
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Operation security</DialogTitle>
        <DialogDescription className="break-all">
          {operationKey}
        </DialogDescription>
      </DialogHeader>
      <OpenapiSecurityForm
        id="openapi-security"
        defaults={{
          operationKey,
          scheme:
            connection.securitySelections[operationKey] ??
            connection.securityScheme,
        }}
        pending={editMutation.isPending}
        error={editMutation.error?.message}
        onSubmit={({ operationKey, scheme }) => {
          editMutation.mutate(
            {
              id: connection.id,
              revision: connection.revision,
              adapter: connection.adapter,
              name: connection.name,
              providerName: connection.providerName,
              endpoint: connection.endpoint,
              network: connection.network,
              protocolVersion: connection.protocolVersion,
              allowPlaintextCredentials: connection.allowPlaintextCredentials,
              securityScheme: connection.securityScheme,
              securitySelections: {
                ...connection.securitySelections,
                [operationKey]: scheme,
              },
              credential:
                connection.credential.type === "header"
                  ? {
                      type: "header",
                      headerName: connection.credential.headerName ?? "",
                    }
                  : { type: connection.credential.type },
            },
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
          disabled={editMutation.isPending}
          onClick={() => {
            return modals.replaceWithModal("connectionInspector", {
              id: connection.id,
            });
          }}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          form="openapi-security"
          disabled={editMutation.isPending}
        >
          Save operation security
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
