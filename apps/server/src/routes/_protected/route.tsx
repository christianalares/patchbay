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
import { ThemeSwitcher } from "../../components/theme-switcher";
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
    <div className="min-h-svh">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-4 px-4 py-4 sm:gap-x-8 sm:px-6">
          <Link
            to="/connections"
            className="flex items-center gap-2 font-semibold tracking-tight"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Icon name="cable" className="size-5" />
            </span>
            <span className="text-base sm:text-lg">Patchbay</span>
          </Link>
          <nav
            aria-label="Main navigation"
            className="order-last flex w-full items-center justify-between gap-1 overflow-x-auto md:order-none md:w-auto"
          >
            {(
              [
                ["/connections", "Connections", "plug"],
                ["/access-groups", "Access Groups", "users"],
                ["/activity", "Activity", "activity"],
                ["/settings", "Settings", "settings"],
              ] as const
            ).map(([to, label, icon]) => {
              return (
                <Link
                  key={to}
                  to={to}
                  activeProps={{
                    className: "bg-primary/10 text-primary",
                    "aria-current": "page",
                  }}
                  className="flex shrink-0 items-center gap-2 rounded-lg px-1.5 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:px-3 sm:text-sm"
                >
                  <Icon name={icon} className="hidden size-4 sm:block" />
                  {label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeSwitcher />
            <Button
              variant="ghost"
              className="size-9 sm:w-auto sm:px-3"
              aria-label={
                logoutOwnerMutation.isPending ? "Signing out…" : "Sign out"
              }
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
              <span className="hidden sm:inline">
                {logoutOwnerMutation.isPending ? "Signing out…" : "Sign out"}
              </span>
            </Button>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        {logoutOwnerMutation.error && (
          <p role="alert" className="mb-5 text-destructive">
            {logoutOwnerMutation.error.message}
          </p>
        )}
        <Outlet />
      </div>
    </div>
  );
}
