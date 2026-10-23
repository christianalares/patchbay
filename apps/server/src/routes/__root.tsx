import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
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
      <html lang="en">
        <head>
          <HeadContent />
        </head>
        <body>
          <Outlet />
          <modals.ModalProvider />
          <alerts.ModalProvider />
          <sheets.ModalProvider />
          <Scripts />
        </body>
      </html>
    </QueryClientProvider>
  );
}
