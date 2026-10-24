import { useMutation } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import type { QueryOutput } from "../../queries";
import { inputValidators } from "../../server-fns";
import { ConnectionForm } from "../forms/connection-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

export function ConnectionEditor({
  connection,
}: {
  connection: QueryOutput["connections"]["list"][number] | undefined;
}) {
  const createConnectionMutation = useMutation(
    mutationOptions.connections.create(),
  );
  const editConnectionMutation = useMutation(
    mutationOptions.connections.edit(),
  );
  const defaults: typeof inputValidators.connections.form._input = connection
    ? {
        adapter: connection.adapter,
        securityScheme: connection.securityScheme,
        securitySelections: connection.securitySelections,
        name: connection.name,
        providerName: connection.providerName,
        endpoint: connection.endpoint,
        network: connection.network,
        allowPlaintextCredentials: connection.allowPlaintextCredentials,
        protocolVersion: connection.protocolVersion,
        credentialType: connection.credential.type,
        headerName: connection.credential.headerName ?? "",
        secret: "",
      }
    : {
        adapter: "remote-mcp",
        securityScheme: "",
        securitySelections: {},
        name: "",
        providerName: "",
        endpoint: "",
        network: "public",
        allowPlaintextCredentials: false,
        protocolVersion: "2026-07-28",
        credentialType: "none",
        headerName: "",
        secret: "",
      };
  const pending =
    createConnectionMutation.isPending || editConnectionMutation.isPending;
  const error = createConnectionMutation.error ?? editConnectionMutation.error;
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>
          {connection ? "Edit Connection" : "Add Connection"}
        </DialogTitle>
        <DialogDescription>
          Save a named MCP endpoint or OpenAPI service base URL. Import an
          OpenAPI description from the Connection inspector after saving.
        </DialogDescription>
      </DialogHeader>
      <ConnectionForm
        id="connection-editor"
        defaults={defaults}
        pending={pending}
        error={error?.message}
        onSubmit={(input) => {
          const settings = inputValidators.connections.form.parse(input);
          if (connection) {
            editConnectionMutation.mutate(
              {
                ...settings,
                id: connection.id,
                revision: connection.revision,
              },
              {
                onSuccess: () => {
                  return modals.popModal();
                },
              },
            );
          } else {
            createConnectionMutation.mutate(settings, {
              onSuccess: () => {
                return modals.popModal();
              },
            });
          }
        }}
      />
      <DialogFooter>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            return modals.popModal();
          }}
        >
          Cancel
        </Button>
        <Button type="submit" form="connection-editor" disabled={pending}>
          {pending ? "Saving…" : "Save Connection"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
