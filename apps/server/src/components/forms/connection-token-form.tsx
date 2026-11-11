import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { FieldError, FieldGroup } from "../ui/field";
import { OwnerInput } from "./owner-input";

type FormInput = typeof inputValidators.connections.form._input;

export function ConnectionTokenForm({
  id,
  defaults,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  defaults: FormInput;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: FormInput) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: inputValidators.connections.form },
    onSubmit: ({ value }) => onSubmit(value),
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
      <FieldGroup>
        <form.Field
          name="secret"
          validators={{
            onSubmit: ({ value }) =>
              value.trim()
                ? undefined
                : { message: "Enter a replacement token." },
          }}
        >
          {(field) => {
            return (
              <OwnerInput
                id={`${id}-secret`}
                label="New token"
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
        {error && <FieldError role="alert">{error}</FieldError>}
        <form.Subscribe selector={(state) => state.values.secret}>
          {(secret) => {
            return (
              <p className="text-sm text-muted-foreground">
                {secret
                  ? "The new token will replace the saved credential."
                  : "Enter a replacement token to continue."}
              </p>
            );
          }}
        </form.Subscribe>
      </FieldGroup>
    </form>
  );
}
