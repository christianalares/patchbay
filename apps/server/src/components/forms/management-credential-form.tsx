import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import type { MutationInput } from "../../mutations";
import { inputValidators } from "../../server-fns";
import { Field, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { OwnerInput } from "./owner-input";

export function ManagementCredentialForm({
  id,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: MutationInput["management"]["create"]) => void;
}) {
  const defaults: MutationInput["management"]["create"] = {
    label: "",
    days: 30,
    password: "",
  };
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: inputValidators.management.create },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <ClientOnly fallback={<p>Loading form…</p>}>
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
          <form.Field name="label">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-label`}
                  label="Credential name"
                  pending={pending}
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  autoComplete="off"
                />
              );
            }}
          </form.Field>
          <form.Field name="days">
            {(field) => {
              return (
                <Field data-invalid={field.state.meta.errors.length > 0}>
                  <FieldLabel htmlFor={`${id}-days`}>
                    Expires after (days)
                  </FieldLabel>
                  <Input
                    id={`${id}-days`}
                    type="number"
                    min={1}
                    max={90}
                    value={field.state.value}
                    disabled={pending}
                    onChange={(event) => {
                      return field.handleChange(Number(event.target.value));
                    }}
                    onBlur={field.handleBlur}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={`${id}-expiry-help ${id}-days-error`}
                  />
                  <p
                    id={`${id}-expiry-help`}
                    className="text-sm text-muted-foreground"
                  >
                    Choose 1–90 days. Credentials never renew automatically.
                  </p>
                  <FieldError
                    id={`${id}-days-error`}
                    errors={field.state.meta.errors}
                  />
                </Field>
              );
            }}
          </form.Field>
          <form.Field name="password">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-password`}
                  label="Current password"
                  type="password"
                  pending={pending}
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  autoComplete="current-password"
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
