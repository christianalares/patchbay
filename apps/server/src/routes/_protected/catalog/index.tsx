import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_protected/catalog/")({
  beforeLoad: () => {
    throw redirect({ to: "/connections" });
  },
});
