import { suggestShortcutPrefix } from "@patchbay/contracts";
import { useForm, useStore } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import { inputValidators } from "../../server-fns";
import { FieldError, FieldGroup } from "../ui/field";
import { OwnerInput } from "./owner-input";

type FormInput = typeof inputValidators.workspaces.create._input;

export function WorkspaceNameForm({
  id,
  name,
  showShortcutSuggestion = false,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  name: string;
  showShortcutSuggestion?: boolean;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: FormInput) => void;
}) {
  const defaultValues: FormInput = { name, prefix: "" };
  const form = useForm({
    defaultValues,
    validators: { onSubmit: inputValidators.workspaces.create },
    onSubmit: ({ value }) => onSubmit(value),
  });
  const suggestedPrefix = useStore(form.store, (state) =>
    suggestShortcutPrefix(state.values.name),
  );

  return (
    <ClientOnly fallback={<p role="status">Loading Workspace form…</p>}>
      <form
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending) {
            void form.handleSubmit();
          }
        }}
      >
        <FieldGroup>
          <form.Field name="name">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-name`}
                  label="Workspace name"
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  pending={pending}
                />
              );
            }}
          </form.Field>
          {showShortcutSuggestion && (
            <form.Field name="prefix">
              {(field) => {
                return (
                  <>
                    <OwnerInput
                      id={`${id}-prefix`}
                      label="Shortcut Prefix"
                      placeholder={suggestedPrefix}
                      value={field.state.value ?? ""}
                      onChange={field.handleChange}
                      onBlur={field.handleBlur}
                      errors={field.state.meta.errors}
                      pending={pending}
                      descriptionId={`${id}-prefix-description`}
                    />
                    <p
                      id={`${id}-prefix-description`}
                      className="text-sm text-muted-foreground"
                    >
                      Leave blank to use the suggested prefix.
                    </p>
                  </>
                );
              }}
            </form.Field>
          )}
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
      </form>
    </ClientOnly>
  );
}
