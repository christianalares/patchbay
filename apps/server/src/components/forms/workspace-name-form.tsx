import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import { inputValidators } from "../../server-fns";
import { FieldError, FieldGroup } from "../ui/field";
import { OwnerInput } from "./owner-input";

type FormInput = typeof inputValidators.workspaces.create._input;

export function WorkspaceNameForm({
  id,
  name,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  name: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: FormInput) => void;
}) {
  const form = useForm({
    defaultValues: { name },
    validators: { onSubmit: inputValidators.workspaces.create },
    onSubmit: ({ value }) => onSubmit(value),
  });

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
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
      </form>
    </ClientOnly>
  );
}
