import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { OwnerInput } from "./owner-input";
export function CredentialScopeTokenForm({
  id,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (secret: string) => void;
}) {
  const form = useForm({
    defaultValues: { secret: "" },
    validators: { onSubmit: inputValidators.connections.scopeTokenForm },
    onSubmit: ({ value }) => onSubmit(value.secret),
  });
  return (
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
      <form.Field name="secret">
        {(field) => {
          return (
            <OwnerInput
              id={`${id}-token`}
              label="Replacement token"
              type="password"
              autoComplete="new-password"
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              errors={field.state.meta.errors}
              pending={pending}
            />
          );
        }}
      </form.Field>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
