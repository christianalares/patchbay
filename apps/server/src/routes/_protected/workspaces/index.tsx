import { createFileRoute, notFound, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_protected/workspaces/")({
  beforeLoad: ({ context }) => {
    if (!context.workspace) {
      throw notFound();
    }
    throw redirect({
      to: "/workspaces/$workspaceId",
      params: { workspaceId: context.workspace.id },
    });
  },
});
