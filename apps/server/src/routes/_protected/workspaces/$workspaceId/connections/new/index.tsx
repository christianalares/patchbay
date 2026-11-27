import { createFileRoute } from "@tanstack/react-router";
import { AddConnection } from "../../../../../../components/connections/add-connection";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/connections/new/",
)({ component: AddConnection });
