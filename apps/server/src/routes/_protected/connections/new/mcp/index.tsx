import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { ConnectionEditor } from "../../../../../components/connections/connection-editor";
export const Route = createFileRoute("/_protected/connections/new/mcp/")({
  validateSearch: z.object({ advanced: z.boolean().optional() }),
  component: Screen,
});
function Screen() {
  const search = Route.useSearch();
  return (
    <main className="space-y-6">
      <Link
        to="/connections/new"
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Choose an app
      </Link>
      <ConnectionEditor
        key={String(search.advanced)}
        connection={undefined}
        simple={!search.advanced}
      />
    </main>
  );
}
