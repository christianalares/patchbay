import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { FieldError, FieldGroup } from "../ui/field";
import { OwnerInput } from "./owner-input";

type Input = typeof inputValidators.connections.securityChoice._input;
export function OpenapiSecurityForm({
  id,
  defaults,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  defaults: Input;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: Input) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: inputValidators.connections.securityChoice },
    onSubmit: ({ value }) => {
      return onSubmit(value);
    },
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
        <form.Field name="scheme">
          {(field) => {
            return (
              <OwnerInput
                id={`${id}-scheme`}
                label="Operation security scheme key"
                value={field.state.value}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
                errors={field.state.meta.errors}
                pending={pending}
                descriptionId={`${id}-help`}
              />
            );
          }}
        </form.Field>
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          Choose the exact declared branch matching this Connection's credential
          profile. Empty explicitly selects a declared no-auth branch and sends
          no saved credential. Other alternatives remain unavailable.
        </p>
        {error && <FieldError role="alert">{error}</FieldError>}
      </FieldGroup>
    </form>
  );
}
