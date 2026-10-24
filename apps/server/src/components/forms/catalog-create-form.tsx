import { useForm } from "@tanstack/react-form";
import { inputValidators } from "../../server-fns";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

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
                <Select
                  value={field.state.value}
                  disabled={pending}
                  onValueChange={(value) => {
                    return field.handleChange(
                      value === "internal" ? "internal" : "public",
                    );
                  }}
                >
                  <SelectTrigger id={`${id}-network`} onBlur={field.handleBlur}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="public">Public addresses</SelectItem>
                    <SelectItem value="internal">
                      Explicit internal destination permission
                    </SelectItem>
                  </SelectContent>
                </Select>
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
                  <Field orientation="horizontal">
                    <Checkbox
                      id={`${id}-${name}`}
                      checked={field.state.value}
                      disabled={pending}
                      onCheckedChange={field.handleChange}
                      onBlur={field.handleBlur}
                    />
                    <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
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
