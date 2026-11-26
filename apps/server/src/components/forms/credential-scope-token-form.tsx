import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { OwnerInput } from "./owner-input";
import { TeamCredentialResource } from "./team-credential-resource";
export function CredentialScopeTokenForm({
  id,
  allowTeamCredential = false,
  label = "Replacement token",
  pending,
  error,
  onSubmit,
}: {
  id: string;
  allowTeamCredential?: boolean;
  label?: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (secret: string, teamResource?: string) => void;
}) {
  const defaults: typeof inputValidators.connections.scopeTokenForm._input = {
    secret: "",
    teamResource: "",
  };
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: inputValidators.connections.scopeTokenForm },
    onSubmit: ({ value }) => onSubmit(value.secret, value.teamResource),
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
      <form.Field
        name="secret"
        validators={{
          onSubmit: ({ value }) => {
            return value.trim()
              ? undefined
              : { message: "Enter a replacement token." };
          },
        }}
      >
        {(field) => {
          return (
            <OwnerInput
              id={`${id}-token`}
              label={label}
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
      {allowTeamCredential && (
        <form.Field name="teamResource">
          {(field) => {
            return (
              <TeamCredentialResource
                id={id}
                pending={pending}
                value={field.state.value}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
                errors={field.state.meta.errors}
              />
            );
          }}
        </form.Field>
      )}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
