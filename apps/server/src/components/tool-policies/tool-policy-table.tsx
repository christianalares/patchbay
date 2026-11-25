import { Link } from "@tanstack/react-router";
import type { MutationInput } from "../../mutations";
import { StatusBadge } from "../dashboard/status-badge";
import { Checkbox } from "../ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import {
  accessReason,
  effectLabels,
  type PolicyTool,
  type ToolInventory,
} from "./tool-policy-view";

export function ToolPolicyTable({
  inventory,
  baseline,
  visible,
  pending,
  mode,
  changes,
  rows,
  onRowsChange,
  onRuleChange,
}: {
  inventory: ToolInventory;
  baseline: ToolInventory;
  visible: PolicyTool[];
  pending: boolean;
  mode: ToolInventory["mode"];
  changes: MutationInput["toolPolicies"]["save"]["changes"];
  rows: string[];
  onRowsChange: (rows: string[]) => void;
  onRuleChange: (
    tools: PolicyTool[],
    patch: { selected?: boolean; blocked?: boolean },
  ) => void;
}) {
  const selectedRows = visible.filter((tool) => rows.includes(tool.id));
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table
        aria-label="Tool permissions"
        className="[&_th]:px-3 [&_td]:px-3 [&_td]:py-3"
      >
        <TableHeader>
          <TableRow>
            <TableHead>
              <Checkbox
                aria-label="Select up to 50 visible rows"
                disabled={pending || visible.length === 0}
                checked={
                  visible.length > 0 &&
                  selectedRows.length === Math.min(50, visible.length)
                }
                indeterminate={
                  selectedRows.length > 0 &&
                  selectedRows.length < Math.min(50, visible.length)
                }
                onCheckedChange={(checked) =>
                  onRowsChange(
                    checked ? visible.slice(0, 50).map((tool) => tool.id) : [],
                  )
                }
              />
            </TableHead>
            <TableHead>Tool</TableHead>
            <TableHead>Reviewed effect</TableHead>
            <TableHead>Saved access</TableHead>
            <TableHead>Why</TableHead>
            {mode === "selected" && <TableHead>Include</TableHead>}
            <TableHead>Group rule</TableHead>
            <TableHead>
              <span className="sr-only">Details</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((tool) => {
            const change = changes.find((item) => item.toolId === tool.id);
            const original = baseline.tools.find((item) => item.id === tool.id);
            const selected =
              change?.selected ?? original?.selection?.state === "current";
            const blocked = change?.blocked ?? original?.blocked ?? false;
            return (
              <TableRow key={tool.id} aria-label={tool.name}>
                <TableCell>
                  <Checkbox
                    aria-label={`Select row ${tool.name}`}
                    checked={rows.includes(tool.id)}
                    disabled={
                      pending || (rows.length >= 50 && !rows.includes(tool.id))
                    }
                    onCheckedChange={(checked) =>
                      onRowsChange(
                        checked
                          ? [...rows, tool.id]
                          : rows.filter((id) => id !== tool.id),
                      )
                    }
                  />
                </TableCell>
                <TableCell className="max-w-64 whitespace-normal">
                  <span className="break-words font-mono text-xs font-medium">
                    {tool.name}
                  </span>
                  {change && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      Unsaved
                    </span>
                  )}
                  {tool.selection?.state === "invalidated" && (
                    <p className="mt-1 text-xs text-warning">
                      Selection needs review
                    </p>
                  )}
                  {mode !== "selected" &&
                    tool.selection?.state === "current" && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Saved for Selected tools
                      </p>
                    )}
                  {tool.classification.saved?.state === "invalidated" && (
                    <p className="mt-1 text-xs text-warning">
                      Effect review expired
                    </p>
                  )}
                </TableCell>
                <TableCell>
                  <StatusBadge
                    tone={
                      tool.classification.value === "unknown"
                        ? "warning"
                        : tool.classification.value === "read-only"
                          ? "info"
                          : "muted"
                    }
                    dot={false}
                  >
                    {effectLabels[tool.classification.value]}
                  </StatusBadge>
                </TableCell>
                <TableCell>
                  <StatusBadge
                    tone={tool.effective.allowed ? "success" : "muted"}
                  >
                    {tool.effective.allowed ? "Allowed" : "Denied"}
                  </StatusBadge>
                </TableCell>
                <TableCell className="max-w-64 whitespace-normal text-muted-foreground">
                  {accessReason(tool)}
                </TableCell>
                {mode === "selected" && (
                  <TableCell>
                    <Checkbox
                      aria-label={`Include ${tool.name}`}
                      checked={selected}
                      disabled={
                        pending ||
                        !tool.available ||
                        !original ||
                        (changes.length >= 50 && !change)
                      }
                      onCheckedChange={(checked) =>
                        onRuleChange([tool], { selected: checked })
                      }
                    />
                  </TableCell>
                )}
                <TableCell>
                  <Select
                    value={blocked ? "blocked" : "inherit"}
                    disabled={
                      pending || !original || (changes.length >= 50 && !change)
                    }
                    onValueChange={(value) => {
                      if (value) {
                        onRuleChange([tool], {
                          blocked: value === "blocked",
                        });
                      }
                    }}
                  >
                    <SelectTrigger
                      aria-label={`Group rule for ${tool.name}`}
                      size="sm"
                    >
                      <SelectValue>
                        {blocked ? "Block" : "Use group rule"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="inherit">Use group rule</SelectItem>
                      <SelectItem value="blocked">Block</SelectItem>
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Link
                    to="/connections/$connectionId/tools/$toolId"
                    params={{
                      connectionId: inventory.connectionId,
                      toolId: tool.id,
                    }}
                    search={{ groupId: inventory.id }}
                    className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    aria-label={`Review ${tool.name}`}
                  >
                    Review
                  </Link>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {visible.length === 0 && (
        <p className="p-8 text-center text-sm text-muted-foreground">
          {inventory.tools.length
            ? "No tools match these filters."
            : "No observed tools. Refresh definitions to discover tools."}
        </p>
      )}
    </div>
  );
}
