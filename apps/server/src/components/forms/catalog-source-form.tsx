import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Field, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

const schema = inputValidators.catalog.source;
type InputValue = typeof schema._input;
export function CatalogSourceForm({
  id,
  defaults,
  pending,
  error,
  onSubmit,
}: {
  id: string;
  defaults: InputValue;
  pending: boolean;
  error: string | undefined;
  onSubmit: (value: InputValue) => void;
}) {
  const form = useForm({
    defaultValues: defaults,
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
            ["url", "Exact catalog URL"],
            ["catalogId", "Catalog identity"],
          ] as const
        ).map(([name, label]) => {
          return (
            <form.Field name={name} key={name}>
              {(field) => {
                return (
                  <Field data-invalid={field.state.meta.errors.length > 0}>
                    <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
                    <Input
                      id={`${id}-${name}`}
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
        <form.Field name="publicKeys">
          {(field) => {
            return (
              <Field data-invalid={field.state.meta.errors.length > 0}>
                <FieldLabel htmlFor={`${id}-keys`}>
                  Pinned Ed25519 public keys (DER-SPKI, base64url; one per line)
                </FieldLabel>
                <Textarea
                  id={`${id}-keys`}
                  value={field.state.value.join("\n")}
                  disabled={pending}
                  onChange={(event) =>
                    field.handleChange(event.target.value.split("\n"))
                  }
                  onBlur={field.handleBlur}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby={`${id}-keys-error`}
                />
                <FieldError
                  id={`${id}-keys-error`}
                  errors={field.state.meta.errors}
                />
              </Field>
            );
          }}
        </form.Field>
        {(
          [
            ["enabled", "Enable scheduled catalog checks"],
            ["development", "Controlled literal-loopback development source"],
          ] as const
        ).map(([name, label]) => {
          return (
            <form.Field name={name} key={name}>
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
