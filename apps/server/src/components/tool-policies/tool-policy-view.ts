import type { QueryOutput } from "../../queries";

export type ToolInventory = QueryOutput["toolPolicies"]["inventory"];
export type PolicyTool = ToolInventory["tools"][number];

export const effectLabels = {
  unknown: "Unreviewed",
  "read-only": "Read-only",
  mutating: "Writes / changes data",
};

export function accessReason(tool: PolicyTool) {
  switch (tool.effective.reason) {
    case "all-tools":
      return "Allowed by All tools";
    case "selected":
      return "Selected for this group";
    case "owner-read-only":
      return "Reviewed as read-only";
    case "blocked":
      return "Blocked for this group";
    case "not-selected":
      return tool.selection?.state === "invalidated"
        ? "Definition changed; select again"
        : "Not selected for this group";
    case "not-read-only":
      return tool.classification.value === "unknown"
        ? "Needs read-only review"
        : "Changes data; read-only mode";
    default:
      return tool.reason ?? "Definition unavailable";
  }
}
