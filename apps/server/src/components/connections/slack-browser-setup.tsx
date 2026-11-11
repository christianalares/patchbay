import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useReducer, useState } from "react";
import { mutationOptions } from "../../mutations";
import { type QueryOutput, queryOptions } from "../../queries";
import { SlackSessionForm } from "../forms/slack-session-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button, buttonVariants } from "../ui/button";

export function SlackBrowserSetup({
  connection,
}: {
  connection?: Pick<
    QueryOutput["connections"]["inspect"],
    "id" | "revision" | "name"
  >;
}) {
  const profiles = useQuery({
    ...queryOptions.connections.slackCliProfiles(),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const connect = useMutation(mutationOptions.connections.connectSlack());
  const navigate = useNavigate();
  const data = profiles.data;
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const helperUrl = `patchbay-slack://connect?origin=${encodeURIComponent(origin)}${connection ? `&id=${connection.id}` : ""}`;
  const [selectionRevision, discardSelection] = useReducer(
    (value: number) => value + 1,
    0,
  );
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>
          {connection ? "Reconnect Slack" : "Connect Slack"}
        </PageTitle>
        <PageDescription>
          Sign in with your Slack account, then choose a workspace. No developer
          app or channel bot is needed.
        </PageDescription>
      </PageHeader>
      <section
        className="space-y-3 rounded-lg border p-5"
        aria-label="Slack sign-in"
      >
        <h2 className="font-semibold">Sign in on this computer</h2>
        <p className="text-sm text-muted-foreground">
          Open the local connector, sign in to Slack, then choose a workspace
          here. This works even when Patchbay runs on another computer.
        </p>
        {origin && (
          <a className={buttonVariants()} href={helperUrl}>
            Sign in to Slack
          </a>
        )}
        <details className="space-y-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Set up the local connector
          </summary>
          <p>
            Install SlackCLI and the Patchbay CLI on this computer once, then
            register the launcher for this installation:
          </p>
          <code className="block overflow-x-auto rounded-md bg-muted p-3">
            patchbay slack install-helper --url{" "}
            {origin
              ? `'${origin.replaceAll("'", "'\\''")}'`
              : "HTTPS_PATCHBAY_ORIGIN"}
          </code>
          <p>
            The dashboard launcher supports macOS. On other platforms, use{" "}
            <code>patchbay slack connect --url HTTPS_PATCHBAY_ORIGIN</code>.
          </p>
        </details>
        <details className="space-y-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Import an existing browser session
          </summary>
          <p className="text-sm text-muted-foreground">
            On the computer running Patchbay, run this command and finish
            signing in on Slack’s website:
          </p>
          <code className="block rounded-md bg-muted p-3 text-sm">
            slackcli auth login-auto
          </code>
          <p className="text-sm text-muted-foreground">
            Then refresh the workspaces below. Your password stays on Slack’s
            website. On a remote server, use Patchbay’s CLI to import a local
            SlackCLI profile instead.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a
              className="text-sm underline"
              href="https://github.com/shaharia-lab/slackcli#-quickstart"
              target="_blank"
              rel="noreferrer"
            >
              Install SlackCLI
            </a>
          </div>
        </details>
        <Button
          variant="outline"
          disabled={profiles.isFetching || connect.isPending}
          onClick={() => {
            discardSelection();
            void profiles.refetch();
          }}
        >
          {profiles.isFetching ? "Refreshing…" : "Refresh signed-in workspaces"}
        </Button>
      </section>
      {profiles.error && <p role="alert">{profiles.error.message}</p>}
      {data && data.profiles.length === 0 && (
        <p role="status">
          Choose Sign in to Slack to connect a workspace from this computer.
        </p>
      )}
      {data && data.profiles.length > 0 && (
        <SlackSessionForm
          key={`${data.revision}:${selectionRevision}`}
          defaults={{
            profile: "",
            sourceRevision: data.revision,
            name: connection?.name ?? "Slack",
            ...(connection
              ? { id: connection.id, revision: connection.revision }
              : {}),
          }}
          profiles={data.profiles}
          pending={connect.isPending}
          onSubmit={(input) => {
            connect.mutate(input, {
              onSuccess: (saved) => {
                return navigate({
                  to: "/connections/$connectionId",
                  params: { connectionId: saved.id },
                });
              },
            });
          }}
        />
      )}
      {connect.error && <p role="alert">{connect.error.message}</p>}
      <p className="text-sm text-muted-foreground">
        Only the selected workspace and user will be saved. Slack controls which
        channels you can access. Browser sessions use an unofficial API and may
        need reconnecting after expiry or logout. Sharing this Connection lets
        permitted consumers act as you.
      </p>
      <PageFooter>
        {!connection && (
          <Link
            className={buttonVariants({ variant: "outline" })}
            to="/connections/new/app"
            search={{
              origin: "bundled",
              provider: "slack",
              setup: "hosted-mcp",
              method: "oauth",
            }}
          >
            Use Slack app OAuth
          </Link>
        )}
        <Button
          type="submit"
          form="slack-session"
          disabled={!data?.profiles.length || connect.isPending}
        >
          {connect.isPending
            ? "Connecting…"
            : connection
              ? "Reconnect workspace"
              : "Connect selected workspace"}
        </Button>
      </PageFooter>
    </PageContent>
  );
}
