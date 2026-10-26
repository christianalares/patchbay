import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldError, FieldLabel } from "../ui/field";
import { OwnerInput } from "./owner-input";

type Input = typeof inputValidators.connections.scopeForm._input;
export function CredentialScopeForm({
  id,
  sourceIdentity,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  sourceIdentity: string | null;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: Input) => void;
}) {
  const form = useForm({
    defaultValues: {
      label: "",
      sourceIdentity: sourceIdentity ?? "",
      secret: "",
      confirmSameSource: false,
    },
    validators: { onSubmit: inputValidators.connections.scopeForm },
    onSubmit: ({ value }) => onSubmit(value),
  });
  return (
    <form
      id={id}
      className="space-y-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void form.handleSubmit();
        }
      }}
    >
      {(
        [
          ["label", "Credential name"],
          ["sourceIdentity", "Source account or resource"],
          ["secret", "Bearer token"],
        ] as const
      ).map(([name, label]) => {
        return (
          <form.Field key={name} name={name}>
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-${name}`}
                  label={label}
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  pending={pending}
                  type={name === "secret" ? "password" : "text"}
                  autoComplete={name === "secret" ? "new-password" : "off"}
                />
              );
            }}
          </form.Field>
        );
      })}
      <p className="text-xs leading-relaxed text-muted-foreground">
        Name this credential for its purpose, such as “Bookkeeping” or “Bank
        statements”. Use a non-secret account label. Credentials for different
        accounts belong in separate Connections. Existing All tools and
        Read-only grants must be changed to Selected tools before adding a
        scope.
      </p>
      <form.Field name="confirmSameSource">
        {(field) => {
          return (
            <Field>
              <div className="flex gap-2">
                <Checkbox
                  id={`${id}-same-source`}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby={`${id}-same-source-error`}
                  checked={field.state.value}
                  onCheckedChange={(value) => {
                    return field.handleChange(value === true);
                  }}
                  disabled={pending}
                />
                <FieldLabel htmlFor={`${id}-same-source`}>
                  This token belongs to the same source account or resource as
                  the primary token
                </FieldLabel>
              </div>
              <FieldError
                id={`${id}-same-source-error`}
                errors={field.state.meta.errors}
              />
            </Field>
          );
        }}
      </form.Field>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
