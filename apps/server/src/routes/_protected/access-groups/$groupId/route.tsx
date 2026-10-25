import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
export const Route = createFileRoute("/_protected/access-groups/$groupId")({
  component: Layout,
});
function Layout() {
  return (
    <main className="min-w-0 space-y-6">
      <Link
        to="/access-groups"
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Access Groups
      </Link>
      <Outlet />
    </main>
  );
}
