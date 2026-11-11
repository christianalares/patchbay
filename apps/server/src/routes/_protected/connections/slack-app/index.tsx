import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { SlackAppSettings } from "../../../../components/connections/slack-app-settings";
import {
  PageContent,
  PageDescription,
  PageHeader,
  PageTitle,
} from "../../../../components/page";

export const Route = createFileRoute("/_protected/connections/slack-app/")({
  validateSearch: z.object({ connection: z.uuid().optional() }),
  component: Screen,
  errorComponent: () => {
    return (
      <p role="alert">
        Slack app setup could not be loaded. Reload to try again.
      </p>
    );
  },
});

function Screen() {
  const { connection } = Route.useSearch();
  return (
    <main>
      <PageContent>
        {connection ? (
          <Link
            to="/connections/$connectionId/authentication"
            params={{ connectionId: connection }}
            className="text-sm text-muted-foreground hover:underline"
          >
            Back to connection
          </Link>
        ) : (
          <Link
            to="/connections"
            className="text-sm text-muted-foreground hover:underline"
          >
            Back to Connections
          </Link>
        )}
        <PageHeader>
          <PageTitle>Slack app setup</PageTitle>
          <PageDescription>
            Manage the Slack app shared by this installation's workspace
            Connections.
          </PageDescription>
        </PageHeader>
        <SlackAppSettings />
      </PageContent>
    </main>
  );
}
