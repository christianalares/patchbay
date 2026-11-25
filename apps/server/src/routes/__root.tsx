import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { ThemeProvider, themeScript } from "../components/theme-provider";
import { TooltipProvider } from "../components/ui/tooltip";
import { alerts, modals, sheets } from "../overlays";
import styles from "../styles.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    head: () => {
      return {
        meta: [
          { charSet: "utf-8" },
          { name: "viewport", content: "width=device-width, initial-scale=1" },
          { title: "Patchbay · Installation" },
        ],
        links: [{ rel: "stylesheet", href: styles }],
      };
    },
    component: Root,
  },
);

function Root() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <html lang="en" suppressHydrationWarning>
        <head>
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static first-paint theme initialization; no external input */}
          <script dangerouslySetInnerHTML={{ __html: themeScript }} />
          <HeadContent />
        </head>
        <body>
          <ThemeProvider>
            <TooltipProvider>
              <Outlet />
              <modals.ModalProvider />
              <alerts.ModalProvider />
              <sheets.ModalProvider />
            </TooltipProvider>
          </ThemeProvider>
          <Scripts />
        </body>
      </html>
    </QueryClientProvider>
  );
}
