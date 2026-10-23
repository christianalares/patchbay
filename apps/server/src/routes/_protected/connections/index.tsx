import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent } from "../../../components/ui/card";
import { queryOptions } from "../../../queries";

export const Route = createFileRoute("/_protected/connections/")({
  component: Connections,
});
function Connections() {
  const ownerQuery = useSuspenseQuery(queryOptions.owner.current());
  return (
    <main>
      <h1 className="text-3xl font-semibold tracking-tight">Connections</h1>
      <p className="mt-3 text-muted-foreground">
        Signed in as {ownerQuery.data.identifier}
      </p>
      <Card className="mt-8">
        <CardContent>
          <p>Your installation is ready for administration.</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Connection setup will be available in a later build.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
