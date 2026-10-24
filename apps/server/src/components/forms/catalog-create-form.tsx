import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Field, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

const schema = inputValidators.catalog.createForm;
type InputValue = typeof schema._input;
export function CatalogCreateForm({
  id,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  pending: boolean;
  error: string | undefined;
  onSubmit: (input: InputValue) => void;
}) {
  const form = useForm({
    defaultValues: {
      name: "",
      account: "",
      resource: "",
      network: "public",
      allowPlaintextCredentials: false,
      acknowledgeStale: false,
      secret: "",
    } as InputValue,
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
        {(
          [
            ["name", "Connection name"],
            ["account", "Account decision"],
            ["resource", "Resource decision"],
            [
              "secret",
              "Credential (protected input; optional for no auth or OAuth)",
            ],
          ] as const
        ).map(([name, label]) => {
          return (
            <form.Field key={name} name={name}>
              {(field) => {
                return (
                  <Field data-invalid={field.state.meta.errors.length > 0}>
                    <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
                    <Input
                      id={`${id}-${name}`}
                      type={name === "secret" ? "password" : "text"}
                      value={field.state.value}
                      disabled={pending}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      onBlur={field.handleBlur}
                      aria-invalid={field.state.meta.errors.length > 0}
                      aria-describedby={`${id}-${name}-error`}
                    />
                    <FieldError
                      id={`${id}-${name}-error`}
                      errors={field.state.meta.errors}
                    />
                  </Field>
                );
              }}
            </form.Field>
          );
        })}
        <form.Field name="network">
          {(field) => {
            return (
              <Field>
                <FieldLabel htmlFor={`${id}-network`}>
                  Network permission
                </FieldLabel>
                <select
                  id={`${id}-network`}
                  value={field.state.value}
                  disabled={pending}
                  onChange={(event) => {
                    return field.handleChange(
                      event.target.value === "internal" ? "internal" : "public",
                    );
                  }}
                  onBlur={field.handleBlur}
                  className="h-9 rounded border px-3"
                >
                  <option value="public">Public addresses</option>
                  <option value="internal">
                    Explicit internal destination permission
                  </option>
                </select>
              </Field>
            );
          }}
        </form.Field>
        {(
          [
            [
              "allowPlaintextCredentials",
              "Accept plaintext credentials at this internal target",
            ],
            ["acknowledgeStale", "Acknowledge this stale cached revision"],
          ] as const
        ).map(([name, label]) => {
          return (
            <form.Field key={name} name={name}>
              {(field) => {
                return (
                  <Field>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={field.state.value}
                        disabled={pending}
                        onChange={(event) =>
                          field.handleChange(event.target.checked)
                        }
                      />
                      {label}
                    </label>
                  </Field>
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
