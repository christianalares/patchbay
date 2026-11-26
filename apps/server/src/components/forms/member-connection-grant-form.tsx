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
const validator = inputValidators.memberConnectionGrants.save;

const modeHelp = {
  all: "Allows every available tool, including new tools.",
  selected:
    "Allows your current selections. Changed tools need review and selection again.",
  "read-only":
    "Allows only tools with a current Read-only classification. Review effects in Tools.",
};

function grantSubmission(draft: SaveInput): SaveInput {
  return draft.mode === "selected" ? draft : { ...draft, changes: [] };
}

export function MemberConnectionGrantForm({
  id,
  defaults,
  member,
  tools,
  pending,
  error,
  onSave,
}: {
  id: string;
  defaults: SaveInput;
  member: Matrix["members"][number];
  tools: Matrix["tools"];
  pending: boolean;
  error: string | undefined;
  onSave: (input: SaveInput) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: {
      onSubmit: ({ value }) => {
        return validator.safeParse(grantSubmission(value)).success
          ? undefined
          : "Save up to 50 tool selection changes at a time.";
      },
    },
    onSubmit: ({ value }) => onSave(grantSubmission(value)),
  });

  return (
    <form
      id={id}
      noValidate
      className="space-y-4"
      aria-describedby={error ? `${id}-error` : undefined}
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
      <form.Subscribe
        selector={(state) => [state.values.mode, state.errors] as const}
      >
        {([mode, errors]) => {
          if (mode !== "selected") {
            return null;
          }
          const errorId =
            errors.length > 0 ? `${id}-selection-error` : undefined;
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
                    aria-describedby={errorId}
                    aria-invalid={errors.length > 0}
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
                      const descriptionId = `${selectionId}-description`;
                      const staleSelection = !!original && !original.current;
                      const updateChange = (selected?: boolean) => {
                        const changes = field.state.value.filter(
                          ({ toolId }) => toolId !== tool.id,
                        );
                        if (selected !== undefined) {
                          changes.push({
                            toolId: tool.id,
                            definitionFingerprint: tool.fingerprint,
                            observationRevision: tool.observationRevision,
                            selected,
                          });
                        }
                        field.handleChange(changes);
                      };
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
                            aria-describedby={
                              errorId
                                ? `${descriptionId} ${errorId}`
                                : descriptionId
                            }
                            onCheckedChange={(selected) => {
                              updateChange(
                                selected === (original?.current ?? false)
                                  ? undefined
                                  : selected,
                              );
                            }}
                          />
                          <FieldLabel htmlFor={selectionId}>
                            {tool.name}
                          </FieldLabel>
                          <span
                            id={descriptionId}
                            className="text-xs text-muted-foreground"
                          >
                            {!tool.available
                              ? "Unavailable"
                              : effectLabels[tool.classification.value]}
                            {staleSelection &&
                              " · Previous selection invalidated"}
                            {staleSelection &&
                              change?.selected === false &&
                              " · Removal pending"}
                          </span>
                          {staleSelection && !change?.selected && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={pending}
                              aria-label={`${change ? "Undo removal of" : "Remove"} saved selection for ${tool.name}`}
                              aria-describedby={descriptionId}
                              onClick={() =>
                                updateChange(change ? undefined : false)
                              }
                            >
                              {change
                                ? "Undo removal"
                                : "Remove saved selection"}
                            </Button>
                          )}
                        </Field>
                      );
                    })}
                    <FieldError
                      id={errorId}
                      className="p-3"
                      errors={errors.map((message) => ({ message }))}
                    />
                  </fieldset>
                );
              }}
            </form.Field>
          );
        }}
      </form.Subscribe>
      {error && (
        <p id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
