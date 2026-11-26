import { workspaceIdSchema } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { RequestResultError } from "../../../../lib/request-result";
import { queryOptions } from "../../../../queries";

export const Route = createFileRoute("/_protected/workspaces/$workspaceId")({
  beforeLoad: async ({ context, params }) => {
    const requested = workspaceIdSchema.safeParse({ id: params.workspaceId });
    if (!context.personalWorkspace || !requested.success) {
      throw notFound();
    }

    const query = queryOptions.workspaces.inspect(requested.data.id);
    const [error, selectedWorkspace] = await tryCatch(() =>
      context.queryClient.fetchQuery(query),
    );
    if (error instanceof RequestResultError) {
      if (error.code === "WORKSPACE_UNAVAILABLE") {
        context.queryClient.removeQueries(query);
        throw notFound();
      }
      if (error.code === "UNAUTHORIZED") {
        throw redirect({ to: "/login" });
      }
    }
    if (error) {
      throw error;
    }
    return { selectedWorkspace };
  },
  notFoundComponent: () => {
    return <h1 className="text-2xl font-semibold">Workspace not found</h1>;
  },
});
