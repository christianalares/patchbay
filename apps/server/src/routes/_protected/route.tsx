import { ownerReturnPath } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { useMutation } from "@tanstack/react-query";
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { DashboardSidebar } from "../../components/dashboard/dashboard-sidebar";
import { QueryError } from "../../components/dashboard/query-state";
import { Icon } from "../../components/icon";
import { ThemeSwitcher } from "../../components/theme-switcher";
import { SidebarProvider, SidebarTrigger } from "../../components/ui/sidebar";
import { OwnerRequestError } from "../../lib/owner-client";
import { clearProtectedQueries } from "../../lib/protected-cache";
import { mutationOptions } from "../../mutations";
import { queryOptions } from "../../queries";

export const Route = createFileRoute("/_protected")({
  beforeLoad: async ({ context, location }) => {
    const status = await context.queryClient.ensureQueryData(
      queryOptions.installation.status(),
    );
    if (status.mode === "collaborative") {
      const [error, workspace] = await tryCatch(() => {
        return context.queryClient.fetchQuery(
          queryOptions.identity.workspace(),
        );
      });
      if (error || !workspace) {
        clearProtectedQueries(context.queryClient);
        if (error) {
          throw error;
        }
        throw redirect({ to: "/login" });
      }
      return { workspace };
    }

    const [error] = await tryCatch(() => {
      return context.queryClient.fetchQuery(queryOptions.owner.current());
    });
    if (error instanceof OwnerRequestError && error.code === "UNAUTHORIZED") {
      clearProtectedQueries(context.queryClient);
      const returnTo =
        location.pathname.replace(/\/$/, "") === "/connections/slack-login"
          ? ownerReturnPath(
              location.href.replace("/slack-login/?", "/slack-login?"),
            )
          : "/connections";
      throw redirect({ to: "/login", search: { returnTo } });
    }
    if (error) {
      throw error;
    }
    return { workspace: null };
  },
  errorComponent: () => {
    return (
      <p role="alert">
        Dashboard access could not be confirmed. Reload to try again.
      </p>
    );
  },
  component: ProtectedLayout,
});

function ProtectedLayout() {
  const { workspace } = Route.useRouteContext();
  return workspace ? <WorkspaceLayout /> : <OwnerLayout />;
}

function WorkspaceLayout() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <header className="mb-12 flex items-center justify-between gap-4 border-b pb-6">
        <p className="flex items-center gap-2 text-lg font-semibold">
          <Icon name="cable" className="size-5 text-primary" />
          Patchbay
        </p>
        <ThemeSwitcher />
      </header>
      <Outlet />
    </div>
  );
}

function OwnerLayout() {
  const navigate = useNavigate();
  const logoutOwnerMutation = useMutation(mutationOptions.owner.logout());
  return (
    <SidebarProvider style={{ "--sidebar-width": "14.5rem" } as CSSProperties}>
      <a
        href="#dashboard-content"
        className="sr-only z-50 rounded-md bg-foreground p-3 text-background focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <DashboardSidebar
        pending={logoutOwnerMutation.isPending}
        onLogout={() => {
          logoutOwnerMutation.mutate(undefined, {
            onSuccess: () => {
              void navigate({ to: "/login" });
            },
          });
        }}
      />
      <div className="relative flex min-w-0 flex-1 flex-col bg-background">
        <header className="flex h-14 items-center gap-3 border-b px-4 md:hidden">
          <SidebarTrigger />
          <Link to="/connections" className="font-semibold">
            Patchbay
          </Link>
          <div className="ml-auto">
            <ThemeSwitcher />
          </div>
        </header>
        <div
          id="dashboard-content"
          className="min-w-0 flex-1 px-4 py-6 sm:px-6 md:px-8 md:py-8 lg:px-9"
        >
          {logoutOwnerMutation.error && (
            <div className="mb-5">
              <QueryError
                title="Sign out could not be confirmed"
                message={logoutOwnerMutation.error.message}
              />
            </div>
          )}
          <Outlet />
        </div>
      </div>
    </SidebarProvider>
  );
}
