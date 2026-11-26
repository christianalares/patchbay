import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { connectionAccessDenied } from "../../lib/connection-workspace";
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
import {
  ConnectionDestination,
  useConnectionRoutes,
  useConnectionWorkspace,
} from "./connection-workspace";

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
  const scope = useConnectionWorkspace();
  const routes = useConnectionRoutes();
  const createConnectionMutation = useMutation(
    mutationOptions.connections.create(scope),
  );
  const editConnectionMutation = useMutation(
    mutationOptions.connections.edit(scope),
  );
  const defaults: typeof inputValidators.connections.form._input = connection
    ? {
        adapter: connection.adapter,
        securityScheme: connection.securityScheme,
        securitySelections: connection.securitySelections,
        name: connection.name,
        providerName: connection.providerName,
        endpoint: connection.endpoint,
        network: scope ? "public" : connection.network,
        allowPlaintextCredentials: scope
          ? false
          : connection.allowPlaintextCredentials,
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
  if (scope && error && connectionAccessDenied(error)) {
    return <p role="alert">{error.message}</p>;
  }
  const Form = tokenOnly ? ConnectionTokenForm : ConnectionForm;
  return (
    <PageContent>
      <PageHeader>
        {!connection && <ConnectionDestination />}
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
                : scope
                  ? "Edit this Connection's saved name, endpoint and credential settings."
                  : "Save a named MCP endpoint or OpenAPI service base URL. Import an OpenAPI description after saving."}
        </PageDescription>
      </PageHeader>
      <Form
        id="connection-editor"
        defaults={defaults}
        simple={simple}
        allowInternal={!scope}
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
                  return navigate(routes.details(connection.id));
                },
              },
            );
          } else {
            createConnectionMutation.mutate(settings, {
              onSuccess: (created) => {
                return navigate(routes.details(created.id));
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
              ? navigate(routes.details(connection.id))
              : navigate(routes.add());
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

export function ConnectionMcpSetup({
  advanced = false,
}: {
  advanced?: boolean;
}) {
  const routes = useConnectionRoutes();
  const scope = useConnectionWorkspace();
  const simple = !!scope || !advanced;
  return (
    <main className="space-y-6">
      <Link
        {...routes.add()}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Choose an app
      </Link>
      <ConnectionEditor
        key={String(simple)}
        connection={undefined}
        simple={simple}
      />
    </main>
  );
}
