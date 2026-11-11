import { Icon, type IconName } from "../icon";
import { ThemeSwitcher } from "../theme-switcher";
import type { DashboardSearch } from "./dashboard-data";
import { DraftLink } from "./dashboard-elements";

const navigation: {
  view: DashboardSearch["view"];
  label: string;
  icon: IconName;
  count?: number;
}[] = [
  { view: "connections", label: "Connections", icon: "plug", count: 3 },
  { view: "groups", label: "Access groups", icon: "users", count: 3 },
  { view: "clients", label: "Clients", icon: "terminal", count: 5 },
  { view: "activity", label: "Activity", icon: "activity" },
];

export function DashboardSidebar({
  search,
  mobileOpen,
}: {
  search: DashboardSearch;
  mobileOpen: boolean;
}) {
  const currentView = ["enrollment", "policy"].includes(search.view)
    ? "groups"
    : search.view;
  return (
    <aside
      id="draft-navigation"
      className="prototype-sidebar"
      data-mobile-open={mobileOpen}
    >
      <div className="flex items-center gap-2.5 px-2 pb-9 pt-1">
        <span className="prototype-brand">
          <Icon name="cable" className="size-4" />
        </span>
        <DraftLink
          search={{ ...search, view: "activity" }}
          className="text-[15px] font-semibold tracking-tight"
        >
          Patchbay
        </DraftLink>
        <span className="ml-auto font-mono text-[11px] text-muted-foreground">
          v0.9
        </span>
      </div>
      <nav aria-label="Draft navigation">
        <p className="prototype-nav-heading">Workspace</p>
        <div className="space-y-1">
          {navigation.map((item) => {
            return (
              <DraftLink
                key={item.view}
                search={{ ...search, view: item.view }}
                className="prototype-nav-link"
                aria-current={item.view === currentView ? "page" : undefined}
              >
                <Icon name={item.icon} className="size-3.5" />
                <span>{item.label}</span>
                {item.count !== undefined && (
                  <span className="ml-auto text-[11px] text-muted-foreground">
                    {item.count}
                  </span>
                )}
              </DraftLink>
            );
          })}
        </div>
        <p className="prototype-nav-heading mt-5">System</p>
        <DraftLink
          search={{ ...search, view: "settings" }}
          className="prototype-nav-link"
          aria-current={currentView === "settings" ? "page" : undefined}
        >
          <Icon name="settings" className="size-3.5" />
          Settings
        </DraftLink>
      </nav>
      <div className="mt-auto pt-8">
        <div className="prototype-theme-row">
          <span className="text-xs text-muted-foreground">Appearance</span>
          <ThemeSwitcher />
        </div>
        <div className="mt-4 border-t pt-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="prototype-live-dot" />
            <span className="font-mono">127.0.0.1:3000</span>
            <span className="ml-auto text-[11px]">running</span>
          </div>
          <div className="mt-3 flex items-center gap-2.5 text-xs text-muted-foreground">
            <span className="flex size-6 items-center justify-center rounded-full bg-muted text-foreground">
              D
            </span>
            demo@example.test
          </div>
        </div>
      </div>
    </aside>
  );
}
