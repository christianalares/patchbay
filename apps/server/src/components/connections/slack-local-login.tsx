import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { type MutationInput, mutationOptions } from "../../mutations";
import { queryOptions } from "../../queries";
import { SlackSessionForm } from "../forms/slack-session-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button } from "../ui/button";

export function SlackLocalLogin({
  attemptId,
  challenge,
  id,
}: Pick<
  MutationInput["slackLogin"]["approve"],
  "attemptId" | "challenge" | "id"
>) {
  const approve = useMutation(mutationOptions.slackLogin.approve());
  const select = useMutation(mutationOptions.slackLogin.select());
  const cancel = useMutation(mutationOptions.slackLogin.cancel());
  const connection = useQuery({
    ...queryOptions.connections.inspect(id ?? ""),
    enabled: !!id,
  });
  const status = useQuery({
    ...queryOptions.slackLogin.status(attemptId),
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      return query.state.error ||
        (state && ["connected", "failed", "cancelled"].includes(state))
        ? false
        : 1000;
    },
    refetchOnWindowFocus: false,
  });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const data = status.data;
  useEffect(() => {
    if (data?.state === "connected" && data.connectionId) {
      const connectionId = data.connectionId;
      let mounted = true;
      void queryClient
        .invalidateQueries(queryOptions.connections.list())
        .then(() => {
          if (mounted) {
            void navigate({
              to: "/connections/$connectionId",
              params: { connectionId },
            });
          }
        });
      return () => {
        mounted = false;
      };
    }
  }, [data?.state, data?.connectionId, navigate, queryClient]);
  const approved = !!data && data.state !== "pending";
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>{id ? "Reconnect Slack" : "Connect Slack"}</PageTitle>
        <PageDescription>
          Sign in on this computer and save the workspace you choose to
          Patchbay.
        </PageDescription>
      </PageHeader>
      {!approved && (
        <section className="space-y-4 rounded-lg border p-5">
          <p>
            Continue to open Slack’s sign-in window using the local connector.
            Your Slack password stays on Slack’s website. Only the workspace and
            user you select afterward will be saved.
          </p>
          <Button
            disabled={approve.isPending || (!!id && !connection.data)}
            onClick={() =>
              approve.mutate({
                attemptId,
                challenge,
                name: connection.data?.name ?? "Slack",
                ...(id && connection.data
                  ? { id, revision: connection.data.revision }
                  : {}),
              })
            }
          >
            {approve.isPending ? "Starting…" : "Continue to Slack"}
          </Button>
        </section>
      )}
      {data?.state === "signing-in" && (
        <p role="status">
          Finish signing in in the Slack window on this computer. Your
          workspaces will appear here automatically.
        </p>
      )}
      {data?.state === "select-workspace" && data.sourceRevision && (
        <SlackSessionForm
          defaults={{
            profile: "",
            sourceRevision: data.sourceRevision,
            name: data.name ?? "Slack",
            ...(data.id ? { id: data.id, revision: data.revision } : {}),
          }}
          profiles={data.profiles}
          pending={select.isPending}
          onSubmit={(input) => select.mutate({ ...input, attemptId })}
        />
      )}
      {data && ["selected", "completing", "connected"].includes(data.state) && (
        <p role="status">
          Verifying your selected Slack workspace and saving the Connection…
        </p>
      )}
      {data && ["failed", "cancelled"].includes(data.state) && (
        <p role="alert">
          Slack sign-in{" "}
          {data.state === "cancelled" ? "was cancelled" : "could not finish"}.
          Return to Add Slack and start again.
        </p>
      )}
      {Object.entries({
        approve: approve.error,
        status: status.error,
        select: select.error,
        cancel: cancel.error,
        connection: connection.error,
      }).map(([operation, error]) => {
        return error ? (
          <p role="alert" key={operation}>
            {error.message}
          </p>
        ) : null;
      })}
      <PageFooter>
        {data?.state === "select-workspace" && (
          <Button
            form="slack-session"
            type="submit"
            disabled={select.isPending}
          >
            {select.isPending ? "Connecting…" : "Connect selected workspace"}
          </Button>
        )}
        {approved &&
          data &&
          !["completing", "connected", "failed", "cancelled"].includes(
            data.state,
          ) && (
            <Button
              variant="outline"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate({ attemptId })}
            >
              Cancel sign-in
            </Button>
          )}
        <Link to="/connections/new" className="text-sm underline">
          Back to Add connection
        </Link>
      </PageFooter>
    </PageContent>
  );
}
