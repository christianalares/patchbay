import { useForm } from "@tanstack/react-form";
import { ClientOnly } from "@tanstack/react-router";
import type { MutationInput } from "../../mutations";
import { inputValidators } from "../../server-fns";
import { FieldError, FieldGroup } from "../ui/field";
import { OwnerInput } from "./owner-input";

export function OwnerSetupForm({
  id,
  defaults,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  defaults: MutationInput["owner"]["setup"];
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: MutationInput["owner"]["setup"]) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: inputValidators.owner.setup },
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
          <form.Field name="code">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-code`}
                  label="Setup code"
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  autoComplete="off"
                  pending={pending}
                />
              );
            }}
          </form.Field>
          <form.Field name="identifier">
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
                  autoComplete="new-password"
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
