import { createFileRoute, Outlet } from "@tanstack/react-router";

import { Icon } from "../../components/icon";
import { ThemeSwitcher } from "../../components/theme-switcher";

export const Route = createFileRoute("/_public")({ component: PublicLayout });

function PublicLayout() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <header className="mb-12 flex flex-wrap items-start justify-between gap-4 border-b pb-6">
        <div>
          <p className="flex items-center gap-2 text-lg font-semibold">
            <Icon name="cable" className="size-5 text-primary" />
            Patchbay
          </p>
          <p className="text-sm text-muted-foreground">
            Your connections, shared on your terms.
          </p>
        </div>
        <ThemeSwitcher />
      </header>
      <Outlet />
    </div>
  );
}
