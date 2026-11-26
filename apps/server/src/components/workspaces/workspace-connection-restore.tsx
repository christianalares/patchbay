import { useMutation, useQuery } from "@tanstack/react-query";
import {
  type ConnectionWorkspace,
  connectionAccessDenied,
} from "../../lib/connection-workspace";
import { mutationOptions } from "../../mutations";
import { queryOptions } from "../../queries";
import { Button } from "../ui/button";

export function WorkspaceConnectionRestoreReview({
  id,
  scope,
}: {
  id: string;
  scope: ConnectionWorkspace;
}) {
  const query = useQuery(queryOptions.connections.restoreReview(id, scope));
  const confirmRestoreReviewMutation = useMutation(
    mutationOptions.connections.confirmRestoreReview(scope),
  );
  const error = query.error ?? confirmRestoreReviewMutation.error;
  const review =
    connectionAccessDenied(query.error) ||
    connectionAccessDenied(confirmRestoreReviewMutation.error)
      ? undefined
      : query.data;
  return (
    <section
      aria-label="Connection recovery"
      className="space-y-3 rounded-md border p-4"
    >
      <h2 className="font-semibold">Review archived Connection</h2>
      {query.isPending && <p role="status">Loading the archived binding…</p>}
      {error && (
        <p role="alert" className="text-sm">
          {error.message}
        </p>
      )}
      {review && (
        <>
          <p className="text-sm">
            Confirm the provider binding from the backup made on{" "}
            <time dateTime={review.exportTime}>{review.exportTime}</time>.
          </p>
          <dl className="break-all text-sm">
            <dt className="font-medium">Endpoint and network</dt>
            <dd>
              {review.endpoint} ({review.network})
            </dd>
            <dt className="font-medium">Account and resource</dt>
            <dd>
              {review.account} · {review.resource}
            </dd>
            {review.newCallback && (
              <>
                <dt className="font-medium">Provider callback</dt>
                <dd>{review.newCallback}</dd>
              </>
            )}
          </dl>
          {review.oauthSetup && (
            <details className="text-sm">
              <summary>Archived OAuth app settings</summary>
              <pre className="whitespace-pre-wrap break-all">
                {JSON.stringify(review.oauthSetup, null, 2)}
              </pre>
            </details>
          )}
          {review.botGrants.length > 0 && (
            <details className="text-sm">
              <summary>Archived Personal Bot grants</summary>
              <pre className="whitespace-pre-wrap break-all">
                {JSON.stringify(review.botGrants, null, 2)}
              </pre>
            </details>
          )}
          <p className="text-sm">
            {review.category === "oauth-fresh-consent"
              ? "Reconnect at the provider to give fresh consent, then refresh tools."
              : "Refresh tools to check the provider connection before making it available."}
          </p>
          <Button
            type="button"
            disabled={confirmRestoreReviewMutation.isPending}
            onClick={() => {
              confirmRestoreReviewMutation.mutate({
                id,
                revision: review.revision,
                bindingDigest: review.bindingDigest,
              });
            }}
          >
            Confirm archived binding
          </Button>
        </>
      )}
    </section>
  );
}
