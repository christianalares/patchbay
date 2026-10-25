import { createFileRoute, Link } from "@tanstack/react-router";
import { AccessGroupEditor } from "../../../../components/access-groups/access-group-editor";
export const Route = createFileRoute("/_protected/access-groups/new/")({
  component: Screen,
});
function Screen() {
  return (
    <main className="space-y-6">
      <Link
        to="/access-groups"
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Access Groups
      </Link>
      <AccessGroupEditor group={undefined} />
    </main>
  );
}
