import { workspaceIdSchema } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import {
  createFileRoute,
  notFound,
  redirect,
  useRouter,
} from "@tanstack/react-router";
import { QueryError } from "../../../../components/dashboard/query-state";
import { clearDeniedWorkspaceQueries } from "../../../../lib/protected-cache";
import { RequestResultError } from "../../../../lib/request-result";
import { queryOptions } from "../../../../queries";

export const Route = createFileRoute("/_protected/workspaces/$workspaceId")({
  beforeLoad: async ({ context, params }) => {
    const requested = workspaceIdSchema.safeParse({ id: params.workspaceId });
    if (!context.personalWorkspace || !requested.success) {
      throw notFound();
    }

    const personalId = context.personalWorkspace.id;
    const query = queryOptions.workspaces.inspect(
      personalId,
      requested.data.id,
    );
    const [error, selectedWorkspace] = await tryCatch(() =>
      context.queryClient.fetchQuery(query),
    );
    if (error instanceof RequestResultError) {
      if (error.code === "WORKSPACE_UNAVAILABLE") {
        clearDeniedWorkspaceQueries(
          context.queryClient,
          personalId,
          requested.data.id,
        );
        throw notFound();
      }
      if (error.code === "UNAUTHORIZED") {
        throw redirect({ to: "/login" });
      }
    }
    if (error) {
      throw error;
    }
    return { personalId, selectedWorkspace };
  },
  errorComponent: WorkspaceLoadError,
  notFoundComponent: () => {
    return <h1 className="text-2xl font-semibold">Workspace not found</h1>;
  },
});

function WorkspaceLoadError() {
  const router = useRouter();
  return (
    <QueryError
      title="Workspace could not be loaded"
      message="Retry or choose another Workspace from the picker."
      onRetry={() => {
        void router.invalidate();
      }}
    />
  );
}
