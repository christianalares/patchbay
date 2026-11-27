import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import type { MutationInput } from "../../mutations";
import { inputValidators } from "../../server-fns";
import { Field, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

export function OperatorSetupForm({
  id,
  label,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  label: string;
  pending: boolean;
  error?: string | undefined;
  onSubmit: (input: MutationInput["identity"]["setup"]) => void;
}) {
  const form = useForm({
    defaultValues: { code: "" },
    validators: { onSubmit: inputValidators.identity.setup },
    onSubmit: ({ value }) => onSubmit(value),
  });

  return (
    <ClientOnly fallback={<p role="status">Loading form…</p>}>
      <form
        id={id}
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending) {
            void form.handleSubmit();
          }
        }}
        noValidate
      >
        <FieldGroup>
          <form.Field name="code">
            {(field) => {
              const errors = field.state.meta.errors;
              const invalid = errors.length > 0;
              const inputId = `${id}-code`;
              return (
                <Field data-invalid={invalid}>
                  <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
                  <Input
                    id={inputId}
                    name={field.name}
                    type="password"
                    autoComplete="off"
                    value={field.state.value}
                    disabled={pending}
                    aria-invalid={invalid}
                    aria-describedby={invalid ? `${inputId}-error` : undefined}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                  />
                  <FieldError id={`${inputId}-error`} errors={errors} />
                </Field>
              );
            }}
          </form.Field>
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
      </form>
    </ClientOnly>
  );
}
