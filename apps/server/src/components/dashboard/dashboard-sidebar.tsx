import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { queryOptions } from "../../queries";
import { Icon } from "../icon";
import { ThemeSwitcher } from "../theme-switcher";
import { Avatar, AvatarFallback } from "../ui/avatar";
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
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "../ui/sidebar";

const navigation = [
  { to: "/connections", label: "Connections", icon: "plug" },
  { to: "/access-groups", label: "Access Groups", icon: "users" },
  { to: "/clients", label: "Clients", icon: "terminal" },
  { to: "/activity", label: "Activity", icon: "activity" },
] as const;

export function DashboardSidebar({
  onLogout,
  pending,
}: {
  onLogout: () => void;
  pending: boolean;
}) {
  const location = useLocation();
  const { setOpenMobile } = useSidebar();
  const connections = useQuery(queryOptions.connections.list());
  const groups = useQuery(queryOptions.accessGroups.list());
  const owner = useQuery(queryOptions.owner.current());
  return (
    <Sidebar collapsible="offcanvas" className="border-r">
      <SidebarHeader className="px-5 pb-8 pt-6">
        <Link
          to="/connections"
          className="flex items-center gap-2.5 font-semibold tracking-tight"
          onClick={() => setOpenMobile(false)}
        >
          <span className="flex size-8 items-center justify-center rounded-lg border border-brand/25 bg-brand/10 text-brand">
            <Icon name="cable" className="size-4" />
          </span>
          <span className="text-base">Patchbay</span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Main navigation">
          <SidebarGroup>
            <SidebarGroupLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Workspace
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {navigation.map((item) => {
                  const count =
                    item.to === "/connections"
                      ? connections.data?.length
                      : item.to === "/access-groups"
                        ? groups.data?.length
                        : undefined;
                  return (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton
                        className="h-9 gap-3 text-sm"
                        isActive={location.pathname.startsWith(item.to)}
                        render={
                          <Link
                            to={item.to}
                            aria-current={
                              location.pathname.startsWith(item.to)
                                ? "page"
                                : undefined
                            }
                            onClick={() => setOpenMobile(false)}
                          />
                        }
                      >
                        <Icon
                          name={item.icon}
                          className="size-4 text-muted-foreground"
                        />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                      {count !== undefined && (
                        <SidebarMenuBadge className="text-xs font-normal text-muted-foreground">
                          {count}
                        </SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup className="mt-3">
            <SidebarGroupLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
              System
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    className="h-9 gap-3 text-sm"
                    isActive={location.pathname.startsWith("/settings")}
                    render={
                      <Link
                        to="/settings"
                        onClick={() => setOpenMobile(false)}
                      />
                    }
                  >
                    <Icon
                      name="settings"
                      className="size-4 text-muted-foreground"
                    />
                    Settings
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter className="gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Appearance</span>
          <ThemeSwitcher />
        </div>
        <SidebarSeparator className="mx-0" />
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="size-1.5 rounded-full bg-success ring-3 ring-success/15" />
          Connected to Patchbay
        </div>
        <div className="flex items-center gap-2.5">
          <Avatar size="sm">
            <AvatarFallback>O</AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {owner.data?.identifier ?? "Owner"}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={pending ? "Signing out…" : "Sign out"}
            disabled={pending}
            onClick={onLogout}
          >
            <Icon name="logout" />
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
