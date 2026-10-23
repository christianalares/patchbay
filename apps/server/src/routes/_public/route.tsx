import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_public")({ component: PublicLayout });

function PublicLayout() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <header className="mb-12 border-b pb-6">
        <p className="text-lg font-semibold">Patchbay</p>
        <p className="text-sm text-muted-foreground">
          Your connections, shared on your terms.
        </p>
      </header>
      <Outlet />
    </div>
  );
}
