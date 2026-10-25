import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ActivityFilterForm } from "../../../components/forms/activity-filter-form";
import { Button } from "../../../components/ui/button";
import { type QueryInput, queryOptions } from "../../../queries";
import { inputValidators } from "../../../server-fns";

export const Route = createFileRoute("/_protected/activity/")({
  component: Activity,
});
const defaults: typeof inputValidators.activity.filters._input = {
  outcome: "",
  groupId: "",
  authorizationId: "",
  connectionId: "",
  toolId: "",
  correlationId: "",
  from: "",
  to: "",
};
function Activity() {
  const [filters, setFilters] = useState<QueryInput["activity"]["list"][0]>({});
  const [previous, setPrevious] = useState<Array<string | undefined>>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const activityQuery = useQuery(
    queryOptions.activity.list({ ...filters, ...(cursor ? { cursor } : {}) }),
  );
  return (
    <main className="min-w-0">
      <h1 className="text-3xl font-semibold tracking-tight">Activity</h1>
      <p className="mt-3 mb-6 text-muted-foreground">
        Recent tool calls, kept for 30 days. Request and response contents are
        private.
      </p>
      <details className="mb-6 rounded-lg border p-4">
        <summary className="cursor-pointer font-medium">Filters</summary>
        <ActivityFilterForm
          id="activity-filters"
          defaults={defaults}
          pending={activityQuery.isFetching}
          onSubmit={(input) => {
            const parsed = inputValidators.activity.filters.parse(input);
            setFilters(parsed);
            setCursor(undefined);
            setPrevious([]);
            if (JSON.stringify(parsed) === JSON.stringify(filters) && !cursor) {
              void activityQuery.refetch();
            }
          }}
        />
      </details>
      <div className="my-5 flex flex-wrap gap-3">
        <Button
          variant="outline"
          disabled={activityQuery.isFetching}
          onClick={() => {
            void activityQuery.refetch();
          }}
        >
          Refresh Activity
        </Button>
        {activityQuery.isFetching && <p role="status">Loading Activity…</p>}
      </div>
      {activityQuery.error && (
        <p role="alert" className="mb-5 text-destructive">
          Activity could not be loaded. Your filters are retained. Refresh to
          retry, or apply filters again to restart pagination.
        </p>
      )}
      {activityQuery.data && (
        <div className="grid gap-4">
          {activityQuery.data.items.length === 0 && (
            <p>No Activity matches these filters in the last 30 days.</p>
          )}
          {activityQuery.data.items.map((item) => {
            return (
              <article
                key={item.id}
                className="min-w-0 break-words rounded-lg border p-4"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <time dateTime={new Date(item.startedAt).toISOString()}>
                    {new Date(item.startedAt).toLocaleString()}
                  </time>
                  <strong>{item.outcome}</strong>
                  <span>{item.durationMs} ms</span>
                </div>
                <p className="mt-2 font-medium">
                  {item.connectionName ?? "Unknown connection"} ·{" "}
                  {item.toolName ?? "Unknown tool"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {item.groupName ?? "Unknown group"} ·{" "}
                  {item.clientLabel ?? "Unknown client"}
                </p>
                {item.code && <p className="mt-2 text-sm">{item.code}</p>}
                <details className="mt-3 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">Details</summary>
                  <dl className="mt-2 grid gap-2 break-all">
                    <div>
                      <dt>Access Group ID</dt>
                      <dd>{item.groupId}</dd>
                    </div>
                    <div>
                      <dt>Client Authorization ID</dt>
                      <dd>{item.authorizationId}</dd>
                    </div>
                    <div>
                      <dt>Connection ID</dt>
                      <dd>{item.connectionId ?? "Unavailable"}</dd>
                    </div>
                    <div>
                      <dt>Tool ID</dt>
                      <dd>{item.toolId ?? "Unavailable"}</dd>
                    </div>
                    <div>
                      <dt>Correlation ID</dt>
                      <dd>{item.id}</dd>
                    </div>
                  </dl>
                  <p className="mt-2">
                    Client labels are supplied by clients. Names reflect the
                    time of the call.
                  </p>
                </details>
                {item.mayHaveExecuted && (
                  <p className="mt-2 text-sm">
                    This call may have executed. Inspect provider state before
                    retrying.
                  </p>
                )}
              </article>
            );
          })}
          <div className="flex gap-3">
            <Button
              variant="outline"
              disabled={activityQuery.isFetching || previous.length === 0}
              onClick={() => {
                setCursor(previous.at(-1));
                setPrevious(previous.slice(0, -1));
              }}
            >
              Newer page
            </Button>
            <Button
              variant="outline"
              disabled={
                activityQuery.isFetching || !activityQuery.data.nextCursor
              }
              onClick={() => {
                setPrevious([...previous, cursor]);
                setCursor(activityQuery.data?.nextCursor);
              }}
            >
              Older page
            </Button>
          </div>
        </div>
      )}
    </main>
  );
}
