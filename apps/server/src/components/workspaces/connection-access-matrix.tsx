import { workspaceRoleLabels } from "@patchbay/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  type ConnectionWorkspace,
  connectionAccessDenied,
} from "../../lib/connection-workspace";
import { mutationOptions } from "../../mutations";
import { type QueryOutput, queryOptions } from "../../queries";
import { QueryError } from "../dashboard/query-state";
import { accessModeLabels } from "../forms/access-mode-choices";
import { MemberConnectionGrantForm } from "../forms/member-connection-grant-form";
import { Button } from "../ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";

type Matrix = QueryOutput["memberConnectionGrants"]["matrix"];

export function ConnectionAccessMatrix({
  connectionId,
  scope,
}: {
  connectionId: string;
  scope: ConnectionWorkspace;
}) {
  const matrixQuery = useQuery(
    queryOptions.memberConnectionGrants.matrix(connectionId, scope),
  );
  const saveGrantMutation = useMutation(
    mutationOptions.memberConnectionGrants.save(scope),
  );
  const removeGrantMutation = useMutation(
    mutationOptions.memberConnectionGrants.remove(scope),
  );
  const [draft, setDraft] = useState<{
    member: Matrix["members"][number];
    tools: Matrix["tools"];
  } | null>(null);
  const error = saveGrantMutation.error ?? removeGrantMutation.error;
  const pending = saveGrantMutation.isPending || removeGrantMutation.isPending;
  function refreshAccess() {
    setDraft(null);
    saveGrantMutation.reset();
    removeGrantMutation.reset();
    void matrixQuery.refetch();
  }

  if (matrixQuery.isPending) {
    return <p role="status">Loading member access…</p>;
  }
  if (
    !matrixQuery.data ||
    connectionAccessDenied(matrixQuery.error) ||
    connectionAccessDenied(error)
  ) {
    return (
      <QueryError
        title="Access unavailable"
        message={
          matrixQuery.error?.message ??
          error?.message ??
          "Could not load member access."
        }
        onRetry={refreshAccess}
      />
    );
  }
  const { members, tools } = matrixQuery.data;
  const formId = "member-connection-grant";
  const target = draft && {
    connectionId,
    memberId: draft.member.id,
    revision: draft.member.grant?.revision ?? null,
  };

  return (
    <section aria-label="Connection access" className="space-y-4">
      <h2 className="font-semibold">Member access</h2>
      {matrixQuery.error && <p role="alert">{matrixQuery.error.message}</p>}
      <div className="rounded-lg border bg-card">
        <Table aria-label="Member Connection Grants">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Workspace Member</TableHead>
              <TableHead scope="col">Grant</TableHead>
              <TableHead scope="col">Allowed observed tools</TableHead>
              <TableHead scope="col">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => {
              return (
                <TableRow key={member.id}>
                  <TableCell>
                    <div className="font-medium">{member.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {member.email} · {workspaceRoleLabels[member.role]}
                    </div>
                  </TableCell>
                  <TableCell>
                    {member.grant
                      ? accessModeLabels[member.grant.mode]
                      : "No grant"}
                  </TableCell>
                  <TableCell>{member.grant?.allowedCount ?? 0}</TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={draft !== null || pending}
                      onClick={() => {
                        saveGrantMutation.reset();
                        removeGrantMutation.reset();
                        setDraft({ member, tools });
                      }}
                    >
                      Edit grant
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {draft && target && (
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h3 className="font-medium">Grant for {draft.member.email}</h3>
          <MemberConnectionGrantForm
            key={draft.member.id}
            id={formId}
            defaults={{
              ...target,
              mode: draft.member.grant?.mode ?? "read-only",
              changes: [],
            }}
            member={draft.member}
            tools={draft.tools}
            pending={pending}
            error={error?.message}
            onSave={(input) => {
              removeGrantMutation.reset();
              saveGrantMutation.mutate(input, {
                onSuccess: () => setDraft(null),
              });
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" form={formId} disabled={pending}>
              {saveGrantMutation.isPending ? "Saving…" : "Save grant"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setDraft(null)}
            >
              Cancel
            </Button>
            {draft.member.grant && (
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() => {
                  saveGrantMutation.reset();
                  removeGrantMutation.mutate(target, {
                    onSuccess: () => setDraft(null),
                  });
                }}
              >
                {removeGrantMutation.isPending ? "Removing…" : "Remove grant"}
              </Button>
            )}
          </div>
          {error && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={refreshAccess}
            >
              Discard draft and refresh access
            </Button>
          )}
        </section>
      )}
    </section>
  );
}
