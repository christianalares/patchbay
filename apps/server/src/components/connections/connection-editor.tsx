import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import type { QueryOutput } from "../../queries";
import { inputValidators } from "../../server-fns";
import { ConnectionForm } from "../forms/connection-form";
import { ConnectionTokenForm } from "../forms/connection-token-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button } from "../ui/button";

export function ConnectionEditor({
  connection,
  simple = false,
  tokenOnly = false,
}: {
  simple?: boolean;
  tokenOnly?: boolean;
  connection: QueryOutput["connections"]["list"][number] | undefined;
}) {
  const navigate = useNavigate();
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
        providerName: "MCP server",
        endpoint: "",
        network: "public",
        allowPlaintextCredentials: false,
        protocolVersion: "2025-11-25",
        credentialType: "none",
        headerName: "",
        secret: "",
      };
  const pending =
    createConnectionMutation.isPending || editConnectionMutation.isPending;
  const error = createConnectionMutation.error ?? editConnectionMutation.error;
  const Form = tokenOnly ? ConnectionTokenForm : ConnectionForm;
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>
          {tokenOnly
            ? "Update token"
            : connection
              ? "Edit Connection"
              : simple
                ? "Add MCP server"
                : "Add Connection"}
        </PageTitle>
        <PageDescription>
          {tokenOnly
            ? "Paste a new token from your app. The saved token is never shown."
            : connection?.adapter === "slack-browser"
              ? "Rename this Slack Connection. Use Authentication to reconnect its workspace and user."
              : simple
                ? "Enter the server URL. Add an authentication header or token if your server requires one."
                : "Save a named MCP endpoint or OpenAPI service base URL. Import an OpenAPI description after saving."}
        </PageDescription>
      </PageHeader>
      <Form
        id="connection-editor"
        defaults={defaults}
        simple={simple}
        pending={pending}
        error={error?.message}
        onSubmit={(input) => {
          if (tokenOnly && !input.secret.trim()) {
            return;
          }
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
                  return navigate({
                    to: "/connections/$connectionId",
                    params: { connectionId: connection.id },
                  });
                },
              },
            );
          } else {
            createConnectionMutation.mutate(settings, {
              onSuccess: (created) => {
                return navigate({
                  to: "/connections/$connectionId",
                  params: { connectionId: created.id },
                });
              },
            });
          }
        }}
      />

      <PageFooter>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            return connection
              ? navigate({
                  to: "/connections/$connectionId",
                  params: { connectionId: connection.id },
                })
              : navigate({ to: "/connections/new" });
          }}
        >
          Cancel
        </Button>
        <Button type="submit" form="connection-editor" disabled={pending}>
          {pending ? "Saving…" : "Save Connection"}
        </Button>
      </PageFooter>
    </PageContent>
  );
}
