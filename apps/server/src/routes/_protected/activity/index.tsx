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
        Call metadata retained for 30 days. Client labels are self-reported.
        Labels describe the call time; older records may show only IDs.
        Arguments, results and error bodies are excluded.
      </p>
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
                    {new Date(item.startedAt).toISOString()}
                  </time>
                  <strong>{item.outcome}</strong>
                  <span>{item.durationMs} ms</span>
                </div>
                <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">Access Group</dt>
                    <dd>
                      {item.groupName ?? "Label unavailable"}
                      <span className="block break-all text-xs">
                        {item.groupId}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">
                      Client Authorization · self-reported label
                    </dt>
                    <dd>
                      {item.clientLabel ?? "Label unavailable"}
                      <span className="block break-all text-xs">
                        {item.authorizationId}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Connection</dt>
                    <dd>
                      {item.connectionName ?? "Label unavailable"}
                      <span className="block break-all text-xs">
                        {item.connectionId ?? "Unavailable"}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Tool</dt>
                    <dd>
                      {item.toolName ?? "Label unavailable"}
                      <span className="block break-all text-xs">
                        {item.toolId ?? "Unavailable"}
                      </span>
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 break-all text-xs text-muted-foreground">
                  Correlation ID: {item.id}
                  {item.code ? ` · ${item.code}` : ""}
                </p>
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
