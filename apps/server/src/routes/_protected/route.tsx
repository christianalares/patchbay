import { tryCatch } from "@patchbay/utils";
import { useMutation } from "@tanstack/react-query";
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { Icon } from "../../components/icon";
import { Button } from "../../components/ui/button";
import { OwnerRequestError } from "../../lib/owner-client";
import { clearProtectedQueries } from "../../lib/protected-cache";
import { mutationOptions } from "../../mutations";
import { queryOptions } from "../../queries";

export const Route = createFileRoute("/_protected")({
  beforeLoad: async ({ context }) => {
    const [error] = await tryCatch(() => {
      return context.queryClient.fetchQuery(queryOptions.owner.current());
    });
    if (error instanceof OwnerRequestError && error.code === "UNAUTHORIZED") {
      clearProtectedQueries(context.queryClient);
      throw redirect({ to: "/login", search: { returnTo: "/connections" } });
    }
    if (error) {
      throw error;
    }
  },
  errorComponent: () => {
    return (
      <p role="alert">
        Owner access could not be confirmed. Reload to try again.
      </p>
    );
  },
  component: ProtectedLayout,
});
function ProtectedLayout() {
  const navigate = useNavigate();
  const logoutOwnerMutation = useMutation(mutationOptions.owner.logout());
  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-10 flex flex-wrap items-center justify-between gap-4 border-b pb-6">
        <Link to="/connections" className="text-xl font-semibold">
          Patchbay
        </Link>
        <nav
          aria-label="Main navigation"
          className="flex flex-wrap items-center gap-1"
        >
          <Link
            to="/connections"
            activeProps={{
              className: "bg-muted text-foreground",
              "aria-current": "page",
            }}
            className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted"
          >
            Connections
          </Link>
          <Link
            to="/access-groups"
            activeProps={{
              className: "bg-muted text-foreground",
              "aria-current": "page",
            }}
            className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted"
          >
            Access Groups
          </Link>
          <Link
            to="/activity"
            activeProps={{
              className: "bg-muted text-foreground",
              "aria-current": "page",
            }}
            className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted"
          >
            Activity
          </Link>
        </nav>
        <div className="flex items-center gap-4">
          <Link to="/settings" className="text-sm text-muted-foreground">
            Settings
          </Link>
          <Button
            variant="outline"
            disabled={logoutOwnerMutation.isPending}
            onClick={() => {
              return logoutOwnerMutation.mutate(undefined, {
                onSuccess: () => {
                  void navigate({ to: "/login" });
                },
              });
            }}
          >
            <Icon name="logout" />
            {logoutOwnerMutation.isPending ? "Signing out…" : "Sign out"}
          </Button>
        </div>
      </header>
      {logoutOwnerMutation.error && (
        <p role="alert" className="mb-5 text-destructive">
          {logoutOwnerMutation.error.message}
        </p>
      )}
      <Outlet />
    </div>
  );
}
