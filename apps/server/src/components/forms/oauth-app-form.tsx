import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { FieldError, FieldGroup } from "../ui/field";
import { OwnerInput } from "./owner-input";

const schema = inputValidators.connections.oauthAppForm;

export function OAuthAppForm({
  id,
  clientId,
  providerName,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  clientId: string;
  providerName: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: typeof schema._input) => void;
}) {
  const form = useForm({
    defaultValues: { clientId, clientSecret: "" },
    validators: { onSubmit: schema },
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
        {(["clientId", "clientSecret"] as const).map((name) => {
          return (
            <form.Field key={name} name={name}>
              {(field) => {
                return (
                  <OwnerInput
                    id={`${id}-${name}`}
                    label={
                      name === "clientId"
                        ? `${providerName} client ID`
                        : `${providerName} client secret`
                    }
                    type={name === "clientSecret" ? "password" : "text"}
                    autoComplete="off"
                    value={field.state.value}
                    onChange={field.handleChange}
                    onBlur={field.handleBlur}
                    errors={field.state.meta.errors}
                    pending={pending}
                  />
                );
              }}
            </form.Field>
          );
        })}
        {error && <FieldError role="alert">{error}</FieldError>}
      </FieldGroup>
    </form>
  );
}
