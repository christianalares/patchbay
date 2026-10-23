import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Badge } from "../../components/ui/badge";
import { Card, CardContent } from "../../components/ui/card";
import { queryOptions } from "../../queries";

export const Route = createFileRoute("/_public/")({
  component: InstallationStatus,
  pendingComponent: () => <p role="status">Loading installation status…</p>,
  errorComponent: () => {
    return (
      <p role="alert">
        Installation status is unavailable. Check that the server is running,
        then reload.
      </p>
    );
  },
});

function InstallationStatus() {
  const statusQuery = useSuspenseQuery(queryOptions.installation.status());
  const status = statusQuery.data;

  return (
    <main>
      <p className="mb-2 text-sm text-muted-foreground">Installation</p>
      <h1 className="text-3xl font-semibold tracking-tight">
        Installation status
      </h1>
      <Card className="mt-8" aria-label="Current status">
        <CardContent>
          <Badge>Ready</Badge>
          <p className="mt-2 text-muted-foreground">
            Owner setup {status.setup}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            {status.setup === "required"
              ? "Owner setup is required before you can manage connections."
              : "Sign in as the Owner to manage this installation."}
          </p>
          <Link
            to={status.setup === "required" ? "/setup" : "/login"}
            className="mt-4 inline-block text-sm underline"
          >
            {status.setup === "required"
              ? "Set up Owner access"
              : "Owner sign in"}
          </Link>
          <dl className="mt-6 space-y-4 text-sm">
            <div>
              <dt className="text-muted-foreground">Installation ID</dt>
              <dd className="mt-1 break-all font-mono">
                {status.installationId}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Created</dt>
              <dd className="mt-1 font-mono">{status.createdAt}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </main>
  );
}
