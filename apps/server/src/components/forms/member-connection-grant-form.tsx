import { useForm } from "@tanstack/react-form";
import type { MutationInput } from "../../mutations";
import type { QueryOutput } from "../../queries";
import { inputValidators } from "../../server-fns";
import { effectLabels } from "../tool-policies/tool-policy-view";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { AccessModeChoices } from "./access-mode-choices";

type Matrix = QueryOutput["memberConnectionGrants"]["matrix"];
type SaveInput = MutationInput["memberConnectionGrants"]["save"];
type RemoveInput = MutationInput["memberConnectionGrants"]["remove"];
const validator = inputValidators.memberConnectionGrants.save;

const modeHelp = {
  all: "Allows every available tool, including new tools.",
  selected:
    "Allows your current selections. Changed tools need review and selection again.",
  "read-only":
    "Allows only tools with a current Read-only classification. Review effects in Tools.",
};

export function MemberConnectionGrantForm({
  connectionId,
  member,
  tools,
  pending,
  error,
  onSave,
  onRemove,
  onCancel,
}: {
  connectionId: string;
  member: Matrix["members"][number];
  tools: Matrix["tools"];
  pending: boolean;
  error: string | undefined;
  onSave: (input: SaveInput) => void;
  onRemove: (input: RemoveInput) => void;
  onCancel: () => void;
}) {
  const id = `grant-${member.id}`;
  const target = {
    connectionId,
    memberId: member.id,
    revision: member.grant?.revision ?? null,
  };
  const form = useForm({
    defaultValues: {
      ...target,
      mode: member.grant?.mode ?? "read-only",
      changes: [] as SaveInput["changes"],
    },
    validators: {
      onSubmit: ({ value }) => {
        return validator.safeParse(value).success
          ? undefined
          : "Save up to 50 tool selection changes at a time.";
      },
    },
    onSubmit: ({ value }) => onSave(value),
  });

  return (
    <form
      id={id}
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void form.handleSubmit();
        }
      }}
    >
      <form.Field name="mode">
        {(field) => {
          return (
            <Field>
              <AccessModeChoices
                id={id}
                value={field.state.value}
                pending={pending}
                invalid={field.state.meta.errors.length > 0}
                descriptionId={`${id}-help`}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
              />
              <p id={`${id}-help`} className="text-sm text-muted-foreground">
                {modeHelp[field.state.value]}
              </p>
            </Field>
          );
        }}
      </form.Field>
      <form.Subscribe selector={(state) => state.values.mode}>
        {(mode) => {
          if (mode !== "selected") {
            return null;
          }
          return (
            <form.Field name="changes">
              {(field) => {
                return tools.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Refresh tools from Overview to see tools available for
                    selection.
                  </p>
                ) : (
                  <fieldset
                    className="divide-y rounded-md border"
                    disabled={pending}
                  >
                    <legend className="px-2 text-sm font-medium">
                      Tool selections
                    </legend>
                    {tools.map((tool) => {
                      const original = member.grant?.selections.find(
                        ({ toolId }) => toolId === tool.id,
                      );
                      const change = field.state.value.find(
                        ({ toolId }) => toolId === tool.id,
                      );
                      const selectionId = `${id}-${tool.id}`;
                      return (
                        <Field
                          orientation="horizontal"
                          key={tool.id}
                          className="p-3"
                        >
                          <Checkbox
                            id={selectionId}
                            checked={
                              change?.selected ?? original?.current ?? false
                            }
                            disabled={pending || !tool.available}
                            onCheckedChange={(selected) => {
                              const changes = field.state.value.filter(
                                ({ toolId }) => toolId !== tool.id,
                              );
                              if (selected !== (original?.current ?? false)) {
                                changes.push({
                                  toolId: tool.id,
                                  definitionFingerprint: tool.fingerprint,
                                  observationRevision: tool.observationRevision,
                                  selected,
                                });
                              }
                              field.handleChange(changes);
                            }}
                          />
                          <FieldLabel htmlFor={selectionId}>
                            {tool.name}
                          </FieldLabel>
                          <span className="text-xs text-muted-foreground">
                            {!tool.available
                              ? "Unavailable"
                              : effectLabels[tool.classification.value]}
                            {original &&
                              !original.current &&
                              " · Previous selection invalidated"}
                          </span>
                        </Field>
                      );
                    })}
                  </fieldset>
                );
              }}
            </form.Field>
          );
        }}
      </form.Subscribe>
      <form.Subscribe selector={(state) => state.errors}>
        {(errors) => (
          <FieldError errors={errors.map((message) => ({ message }))} />
        )}
      </form.Subscribe>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save grant"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={onCancel}
        >
          Cancel
        </Button>
        {member.grant && (
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => onRemove(target)}
          >
            Remove grant
          </Button>
        )}
      </div>
    </form>
  );
}
