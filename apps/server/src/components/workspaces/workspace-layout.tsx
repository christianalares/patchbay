import { personalWorkspaceName } from "@patchbay/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, Outlet, useParams } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import { queryOptions } from "../../queries";
import { QueryError } from "../dashboard/query-state";
import { Icon } from "../icon";
import { ThemeSwitcher } from "../theme-switcher";
import { Button } from "../ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar";

export function WorkspaceLayout({ personalId }: { personalId: string }) {
  return (
    <SidebarProvider>
      <a
        href="#workspace-content"
        className="sr-only z-50 rounded-md bg-foreground p-3 text-background focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <WorkspaceSidebar personalId={personalId} />
      <div className="min-w-0 flex-1 bg-background">
        <header className="flex h-14 items-center gap-3 border-b px-4 md:hidden">
          <SidebarTrigger />
          <span className="font-semibold">Patchbay</span>
          <div className="ml-auto">
            <ThemeSwitcher />
          </div>
        </header>
        <div
          id="workspace-content"
          className="mx-auto max-w-3xl px-6 py-8 md:py-12"
        >
          <Outlet />
        </div>
      </div>
    </SidebarProvider>
  );
}

function WorkspaceSidebar({ personalId }: { personalId: string }) {
  const { setOpenMobile } = useSidebar();
  const selectedId = useParams({
    strict: false,
    select: (params) => params.workspaceId,
  });
  const workspaces = useQuery(queryOptions.workspaces.list(personalId));
  const logoutMutation = useMutation(mutationOptions.identity.logout());
  const shared = workspaces.error ? [] : (workspaces.data?.shared ?? []);
  const choices = [
    { id: personalId, name: personalWorkspaceName, kind: "Personal" },
    ...shared.map(({ id, name }) => ({ id, name, kind: "Shared" })),
  ];

  return (
    <Sidebar collapsible="offcanvas" className="border-r">
      <SidebarHeader className="flex-row items-center gap-2.5 px-5 pb-6 pt-6 font-semibold">
        <Icon name="cable" className="size-5 text-primary" />
        Patchbay
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Workspace picker">
          <SidebarGroup>
            <SidebarGroupLabel>Workspaces</SidebarGroupLabel>
            <SidebarGroupContent>
              {workspaces.error && (
                <QueryError
                  title="Workspaces could not be loaded"
                  message={workspaces.error.message}
                />
              )}
              {workspaces.isPending && (
                <p role="status" className="px-2 text-sm">
                  Loading Workspaces…
                </p>
              )}
              <SidebarMenu>
                {choices.map(({ id, name, kind }) => {
                  return (
                    <SidebarMenuItem key={id}>
                      <SidebarMenuButton
                        isActive={selectedId === id}
                        render={
                          <Link
                            to="/workspaces/$workspaceId"
                            params={{ workspaceId: id }}
                            aria-label={`${name} (${kind})`}
                            onClick={() => setOpenMobile(false)}
                          />
                        }
                      >
                        <span className="min-w-0 flex-1 truncate">{name}</span>
                        <span className="shrink-0 text-muted-foreground">
                          {kind}
                        </span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
                <SidebarMenuItem>
                  <SidebarMenuButton
                    render={
                      <Link
                        to="/workspaces/new"
                        onClick={() => setOpenMobile(false)}
                      />
                    }
                  >
                    <Icon name="plus" />
                    <span>Create Shared Workspace</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  render={
                    <Link to="/clients" onClick={() => setOpenMobile(false)} />
                  }
                >
                  <Icon name="terminal" />
                  <span>Clients</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="gap-3 p-4">
        {logoutMutation.error && (
          <QueryError
            title="Sign out could not be confirmed"
            message={logoutMutation.error.message}
          />
        )}
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={logoutMutation.isPending}
            onClick={() => {
              logoutMutation.mutate(undefined, {
                onSuccess: () => window.location.assign("/login"),
              });
            }}
          >
            <Icon name="logout" />
            {logoutMutation.isPending ? "Signing out…" : "Sign out"}
          </Button>
          <ThemeSwitcher />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
