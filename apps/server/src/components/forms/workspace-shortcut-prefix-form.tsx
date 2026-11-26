import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import { inputValidators } from "../../server-fns";
import { FieldError, FieldGroup } from "../ui/field";
import { OwnerInput } from "./owner-input";

const prefixSchema = inputValidators.workspaces.editShortcutPrefix.pick({
  prefix: true,
  observedPrefix: true,
});

export function WorkspaceShortcutPrefixForm({
  id,
  prefix,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  prefix: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (
    input: typeof prefixSchema._input,
    onSaved: (prefix: string) => void,
  ) => void;
}) {
  const form = useForm({
    defaultValues: { prefix, observedPrefix: prefix },
    validators: { onSubmit: prefixSchema },
    onSubmit: ({ value, formApi }) => {
      onSubmit(value, (saved) =>
        formApi.reset({ prefix: saved, observedPrefix: saved }),
      );
    },
  });

  return (
    <ClientOnly fallback={<p role="status">Loading Shortcut Prefix form…</p>}>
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
          <form.Field name="prefix">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-prefix`}
                  label="Shortcut Prefix"
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  pending={pending}
                  descriptionId={`${id}-description`}
                />
              );
            }}
          </form.Field>
          <p id={`${id}-description`} className="text-sm text-muted-foreground">
            Saving changes the names of this Workspace’s Connection Shortcuts on
            the next skill sync.
          </p>
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
      </form>
    </ClientOnly>
  );
}
