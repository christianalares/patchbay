import { useQuery } from "@tanstack/react-query";
import {
  type ConnectionWorkspace,
  connectionAccessDenied,
} from "../../lib/connection-workspace";
import { type QueryOutput, queryOptions } from "../../queries";
import type { inputValidators } from "../../server-fns";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "../ui/field";
import {
  ConnectionGrantMode,
  ConnectionGrantToolSelections,
} from "./connection-grant-fields";

type Draft = (typeof inputValidators.invitations.form._input)["grants"][number];
type Connection = Pick<
  QueryOutput["connections"]["list"][number],
  "id" | "name"
>;

export function InvitationConnectionGrants({
  id,
  connections,
  scope,
  grants,
  pending,
  error,
  onChange,
}: {
  id: string;
  connections: Connection[];
  scope: ConnectionWorkspace;
  grants: Draft[];
  pending: boolean;
  error: string | undefined;
  onChange: (grants: Draft[]) => void;
}) {
  const configured = new Map(
    grants.map((grant) => [grant.connectionId, grant]),
  );
  const availableIds = new Set(connections.map(({ id }) => id));
  const unavailable = grants.filter(
    ({ connectionId }) => !availableIds.has(connectionId),
  );
  return (
    <FieldSet aria-describedby={error ? `${id}-error` : undefined}>
      <FieldLegend>Initial Connection Grants</FieldLegend>
      {connections.length === 0 && (
        <p className="text-sm text-muted-foreground">
          This Workspace has no Connections to grant.
        </p>
      )}
      {connections.map((connection) => {
        const grant = configured.get(connection.id);
        const fieldId = `${id}-${connection.id}`;
        function changeGrant(next?: Draft) {
          const other = grants.filter(
            ({ connectionId }) => connectionId !== connection.id,
          );
          onChange(next ? [...other, next] : other);
        }
        return (
          <div key={connection.id} className="space-y-4 rounded-md border p-3">
            <Field orientation="horizontal">
              <Checkbox
                id={fieldId}
                checked={grant !== undefined}
                disabled={pending}
                onCheckedChange={(checked) => {
                  changeGrant(
                    checked
                      ? {
                          connectionId: connection.id,
                          mode: "read-only",
                          changes: [],
                        }
                      : undefined,
                  );
                }}
              />
              <FieldLabel htmlFor={fieldId}>{connection.name}</FieldLabel>
            </Field>
            {grant && (
              <FieldSet aria-label={`${connection.name} access`}>
                <ConnectionGrantMode
                  id={fieldId}
                  value={grant.mode}
                  pending={pending}
                  onChange={(mode) => changeGrant({ ...grant, mode })}
                />
                {grant.mode === "selected" && (
                  <InvitationToolSelections
                    id={fieldId}
                    scope={scope}
                    grant={grant}
                    pending={pending}
                    onChange={(changes) => changeGrant({ ...grant, changes })}
                  />
                )}
              </FieldSet>
            )}
          </div>
        );
      })}
      {unavailable.length > 0 && (
        <Field orientation="horizontal">
          <p role="alert">A Connection in this draft is no longer available.</p>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              onChange(
                grants.filter(({ connectionId }) =>
                  availableIds.has(connectionId),
                ),
              )
            }
          >
            Remove unavailable grants
          </Button>
        </Field>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </FieldSet>
  );
}

function InvitationToolSelections({
  id,
  scope,
  grant,
  pending,
  onChange,
}: {
  id: string;
  scope: ConnectionWorkspace;
  grant: Draft;
  pending: boolean;
  onChange: (changes: Draft["changes"]) => void;
}) {
  const toolsQuery = useQuery({
    ...queryOptions.memberConnectionGrants.matrix(grant.connectionId, scope),
    select: ({ tools }) => tools,
  });
  if (toolsQuery.isPending) {
    return <p role="status">Loading tool selections…</p>;
  }
  if (!toolsQuery.data || connectionAccessDenied(toolsQuery.error)) {
    return (
      <div className="space-y-2">
        <FieldError>
          {toolsQuery.error?.message ?? "Tool selections are unavailable."}
        </FieldError>
        <Button
          type="button"
          variant="outline"
          disabled={pending || toolsQuery.isFetching}
          onClick={() => void toolsQuery.refetch()}
        >
          Retry loading tools
        </Button>
      </div>
    );
  }
  const tools = toolsQuery.data.filter((tool) => {
    return (
      (tool.available && tool.fingerprint !== null) ||
      grant.changes.some(({ toolId }) => toolId === tool.id)
    );
  });
  return (
    <>
      {toolsQuery.error && <FieldError>{toolsQuery.error.message}</FieldError>}
      <ConnectionGrantToolSelections
        id={id}
        tools={tools}
        changes={grant.changes}
        pending={pending}
        onChange={onChange}
      />
    </>
  );
}
