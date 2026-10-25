import { createFileRoute, Link } from "@tanstack/react-router";
import { AddConnection } from "../../../../components/connections/add-connection";
export const Route = createFileRoute("/_protected/connections/new/")({
  component: Screen,
});
function Screen() {
  return (
    <main className="space-y-6">
      <Link
        to="/connections"
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Connections
      </Link>
      <AddConnection />
    </main>
  );
}
