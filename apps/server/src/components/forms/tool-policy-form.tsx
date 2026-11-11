import { useForm } from "@tanstack/react-form";
import { useState } from "react";
import type { MutationInput } from "../../mutations";
import { inputValidators } from "../../server-fns";
import { StatusBadge } from "../dashboard/status-badge";
import { ToolPolicyTable } from "../tool-policies/tool-policy-table";
import {
  effectLabels,
  type PolicyTool,
  type ToolInventory,
} from "../tool-policies/tool-policy-view";
import { Button } from "../ui/button";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

import { accessModeLabels } from "./access-mode-choices";

type SaveInput = MutationInput["toolPolicies"]["save"];
const validator = inputValidators.toolPolicies.save;
const modeHelp = {
  all: "Every available tool is allowed unless blocked, including new and unreviewed tools.",
  selected:
    "Only your current selections are allowed. New or changed tools need selection again.",
  "read-only":
    "Only tools reviewed as read-only are allowed. Blocks still apply.",
};

export function ToolPolicyForm({
  inventory,
  pending,
  error,
  onSubmit,
}: {
  inventory: ToolInventory;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: SaveInput) => void;
}) {
  // Keep the draft bound to the inventory the Owner opened, including after a background refresh.
  const [baseline] = useState(inventory);
  const form = useForm({
    defaultValues: {
      id: baseline.id,
      connectionId: baseline.connectionId,
      revision: baseline.revision,
      mode: baseline.mode,
      changes: [] as SaveInput["changes"],
      query: "",
      effect: "all",
      access: "all",
      rows: [] as string[],
    },
    validators: {
      onSubmit: ({ value }) => {
        const result = validator.safeParse({
          id: value.id,
          connectionId: value.connectionId,
          revision: value.revision,
          mode: value.mode,
          changes: value.changes,
        });
        return result.success
          ? undefined
          : "Save at most 50 tool edits at a time. Each edit must reference a current tool definition.";
      },
    },
    onSubmit: ({ value }) => {
      onSubmit({
        id: value.id,
        connectionId: value.connectionId,
        revision: value.revision,
        mode: value.mode,
        changes: value.changes,
      });
    },
  });

  function editRules(
    tools: PolicyTool[],
    patch: { selected?: boolean; blocked?: boolean },
  ) {
    const changes = [...form.state.values.changes];
    for (const tool of tools) {
      const original = baseline.tools.find((item) => item.id === tool.id);
      if (!original) {
        continue;
      }
      const index = changes.findIndex((item) => item.toolId === tool.id);
      const change = {
        ...(index < 0 ? {} : changes[index]),
        toolId: original.id,
        definitionFingerprint: original.fingerprint,
        observationRevision: original.observationRevision,
        ...patch,
      };
      if (change.selected === (original.selection?.state === "current")) {
        delete change.selected;
      }
      if (change.blocked === original.blocked) {
        delete change.blocked;
      }
      if (index >= 0) {
        changes.splice(index, 1);
      }
      if (change.selected !== undefined || change.blocked !== undefined) {
        changes.push(change);
      }
    }
    form.setFieldValue("changes", changes);
  }

  return (
    <form
      id="tool-policy"
      noValidate
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void form.handleSubmit();
        }
      }}
    >
      <form.Subscribe selector={(state) => state.values}>
        {(values) => {
          const query = values.query.trim().toLowerCase();
          const visible = inventory.tools.filter((tool) => {
            return (
              tool.name.toLowerCase().includes(query) &&
              (values.effect === "all" ||
                tool.classification.value === values.effect) &&
              (values.access === "all" ||
                (values.access === "allowed"
                  ? tool.effective.allowed
                  : !tool.effective.allowed))
            );
          });
          const selectedRows = visible.filter((tool) =>
            values.rows.includes(tool.id),
          );
          const bulkLimitReached =
            new Set([
              ...values.changes.map((change) => change.toolId),
              ...selectedRows.map((tool) => tool.id),
            ]).size > 50;
          const dirty =
            values.mode !== baseline.mode || values.changes.length > 0;
          const allowed = inventory.tools.filter(
            (tool) => tool.effective.allowed,
          ).length;
          const unreviewed = inventory.tools.filter(
            (tool) => tool.classification.value === "unknown",
          ).length;
          return (
            <>
              <section
                className="space-y-3 rounded-xl border bg-card p-4"
                aria-label="Access mode"
              >
                <form.Field name="mode">
                  {(field) => {
                    return (
                      <Field>
                        <p
                          id="policy-mode-label"
                          className="text-sm font-medium"
                        >
                          Access mode
                        </p>
                        <RadioGroup
                          aria-labelledby="policy-mode-label"
                          aria-describedby="policy-mode-help"
                          value={field.state.value}
                          disabled={pending}
                          onValueChange={(value) => {
                            const parsed =
                              validator.shape.mode.safeParse(value);
                            if (parsed.success) {
                              field.handleChange(parsed.data);
                            }
                          }}
                          onBlur={field.handleBlur}
                          className="flex flex-wrap gap-1"
                        >
                          {Object.entries(accessModeLabels).map(
                            ([value, label]) => {
                              return (
                                <label
                                  key={value}
                                  className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs has-[[data-checked]]:bg-muted"
                                  htmlFor={`policy-mode-${value}`}
                                >
                                  <RadioGroupItem
                                    id={`policy-mode-${value}`}
                                    value={value}
                                  />
                                  {label}
                                </label>
                              );
                            },
                          )}
                        </RadioGroup>
                        <p
                          id="policy-mode-help"
                          className="text-xs text-muted-foreground"
                        >
                          {modeHelp[field.state.value]} Saved selections and
                          blocks remain when switching modes.
                        </p>
                      </Field>
                    );
                  }}
                </form.Field>
              </section>

              <section className="space-y-3" aria-label="Tool access overview">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <section
                    className="min-w-0 flex flex-wrap gap-2"
                    aria-label="Saved access summary"
                  >
                    <StatusBadge tone="success">{allowed} allowed</StatusBadge>
                    <StatusBadge tone="muted">
                      {inventory.tools.length - allowed} denied
                    </StatusBadge>
                    <StatusBadge tone="warning">
                      {unreviewed} unreviewed
                    </StatusBadge>
                  </section>
                  <span className="text-xs text-muted-foreground">
                    Saved access · {accessModeLabels[inventory.mode]} ·{" "}
                    {inventory.tools.length} observed tools
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Unreviewed tools can be allowed in All tools. Reviewed effects
                  describe behavior; they do not grant access.
                </p>
                <div className="flex flex-wrap items-end gap-3">
                  <form.Field name="query">
                    {(field) => {
                      return (
                        <Field className="min-w-48 flex-1">
                          <FieldLabel
                            htmlFor="policy-search"
                            className="sr-only max-w-px"
                          >
                            Search tools
                          </FieldLabel>
                          <Input
                            id="policy-search"
                            placeholder="Search tools…"
                            value={field.state.value}
                            onChange={(event) =>
                              field.handleChange(event.target.value)
                            }
                            onBlur={field.handleBlur}
                          />
                        </Field>
                      );
                    }}
                  </form.Field>
                  <form.Field name="effect">
                    {(field) => {
                      return (
                        <Field className="w-auto">
                          <FieldLabel
                            htmlFor="policy-effect"
                            className="sr-only max-w-px"
                          >
                            Filter by reviewed effect
                          </FieldLabel>
                          <Select
                            value={field.state.value}
                            onValueChange={(value) => {
                              if (value) {
                                field.handleChange(value);
                              }
                            }}
                          >
                            <SelectTrigger id="policy-effect">
                              <SelectValue>
                                {field.state.value === "all"
                                  ? "All effects"
                                  : Object.entries(effectLabels).find(
                                      ([value]) => value === field.state.value,
                                    )?.[1]}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">All effects</SelectItem>
                              {Object.entries(effectLabels).map(
                                ([value, label]) => {
                                  return (
                                    <SelectItem key={value} value={value}>
                                      {label}
                                    </SelectItem>
                                  );
                                },
                              )}
                            </SelectContent>
                          </Select>
                        </Field>
                      );
                    }}
                  </form.Field>
                  <form.Field name="access">
                    {(field) => {
                      return (
                        <Field className="w-auto">
                          <FieldLabel
                            htmlFor="policy-access"
                            className="sr-only max-w-px"
                          >
                            Filter by access
                          </FieldLabel>
                          <Select
                            value={field.state.value}
                            onValueChange={(value) => {
                              if (value) {
                                field.handleChange(value);
                              }
                            }}
                          >
                            <SelectTrigger id="policy-access">
                              <SelectValue>
                                {field.state.value === "all"
                                  ? "All access"
                                  : field.state.value === "allowed"
                                    ? "Allowed"
                                    : "Denied"}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">All access</SelectItem>
                              <SelectItem value="allowed">Allowed</SelectItem>
                              <SelectItem value="denied">Denied</SelectItem>
                            </SelectContent>
                          </Select>
                        </Field>
                      );
                    }}
                  </form.Field>
                </div>
                {selectedRows.length > 0 && (
                  <section
                    className="min-w-0 flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-2 text-xs"
                    aria-label="Bulk tool actions"
                  >
                    {bulkLimitReached && (
                      <p className="w-full text-warning">
                        Save current edits before editing additional rows.
                      </p>
                    )}
                    <span className="mr-auto">
                      {selectedRows.length} visible rows selected
                    </span>
                    {values.mode === "selected" && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pending || bulkLimitReached}
                          onClick={() =>
                            editRules(
                              selectedRows.filter((tool) => tool.available),
                              { selected: true },
                            )
                          }
                        >
                          Include selected rows
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pending || bulkLimitReached}
                          onClick={() =>
                            editRules(selectedRows, { selected: false })
                          }
                        >
                          Exclude selected rows
                        </Button>
                      </>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending || bulkLimitReached}
                      onClick={() => editRules(selectedRows, { blocked: true })}
                    >
                      Block selected rows
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending || bulkLimitReached}
                      onClick={() =>
                        editRules(selectedRows, { blocked: false })
                      }
                    >
                      Remove blocks
                    </Button>
                  </section>
                )}
                <ToolPolicyTable
                  inventory={inventory}
                  baseline={baseline}
                  visible={visible}
                  pending={pending}
                  mode={values.mode}
                  changes={values.changes}
                  rows={values.rows}
                  onRowsChange={(rows) => form.setFieldValue("rows", rows)}
                  onRuleChange={editRules}
                />
                <p className="text-xs text-muted-foreground sm:hidden">
                  Swipe the table to see group rules and review actions.
                </p>
                <p className="text-xs text-muted-foreground">
                  Showing {visible.length} of {inventory.tools.length} observed
                  tools. Checkboxes select rows for bulk actions, not access.
                  Save up to 50 tool edits at a time. Bulk actions affect
                  selected visible rows. A block denies access in every mode.
                </p>
              </section>
              <section
                className="min-w-0 sm:sticky sm:bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 shadow-sm"
                aria-label="Save policy"
              >
                <div className="text-xs text-muted-foreground" role="status">
                  {dirty
                    ? `${values.changes.length} tool edits${values.mode !== baseline.mode ? " and access mode change" : ""} not saved. Saved access stays active until you apply.`
                    : "No unsaved changes. Saved changes apply live to existing clients."}
                </div>
                <Button type="submit" disabled={pending || !dirty}>
                  {pending ? "Saving…" : "Save changes"}
                </Button>
                {error && (
                  <p className="w-full text-sm text-destructive" role="alert">
                    {error}
                  </p>
                )}
                <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                  {(error) => {
                    return error ? (
                      <FieldError
                        className="w-full"
                        errors={[{ message: error }]}
                      />
                    ) : null;
                  }}
                </form.Subscribe>
              </section>
            </>
          );
        }}
      </form.Subscribe>
    </form>
  );
}
