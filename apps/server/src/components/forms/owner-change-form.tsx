import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import type { MutationInput } from "../../mutations";
import { inputValidators } from "../../server-fns";
import { FieldError, FieldGroup } from "../ui/field";
import { OwnerInput } from "./owner-input";

export function OwnerChangeForm({
  id,
  identifier,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  identifier: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: MutationInput["management"]["changeOwner"]) => void;
}) {
  const form = useForm({
    defaultValues: { identifier, password: "", currentPassword: "" },
    validators: { onSubmit: inputValidators.management.changeOwner },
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
          <form.Field name="identifier">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-identifier`}
                  label="Owner identifier"
                  type="email"
                  pending={pending}
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  autoComplete="username"
                />
              );
            }}
          </form.Field>
          <form.Field name="password">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-new-password`}
                  label="Replacement password"
                  type="password"
                  pending={pending}
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  autoComplete="new-password"
                  descriptionId={`${id}-password-help`}
                />
              );
            }}
          </form.Field>
          <p
            id={`${id}-password-help`}
            className="text-sm text-muted-foreground"
          >
            Use 15–128 characters, including spaces.
          </p>
          <form.Field name="currentPassword">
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
