import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import type { MutationInput } from "../../mutations";
import { inputValidators } from "../../server-fns";
import { FieldError, FieldGroup } from "../ui/field";
import { OwnerInput } from "./owner-input";

export function OwnerLoginForm({
  id,
  defaults,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  defaults: MutationInput["owner"]["login"];
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: MutationInput["owner"]["login"]) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: inputValidators.owner.login },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <ClientOnly fallback={<p role="status">Loading Owner form…</p>}>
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
          <form.Field name="email">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-identifier`}
                  label="Owner identifier"
                  type="email"
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  autoComplete="username"
                  pending={pending}
                />
              );
            }}
          </form.Field>
          <form.Field name="password">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-password`}
                  label="Password"
                  type="password"
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  autoComplete="current-password"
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
