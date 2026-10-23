import { Field, FieldError, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";

export function OwnerInput({
  id,
  label,
  value,
  onChange,
  onBlur,
  errors,
  type = "text",
  autoComplete,
  pending,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  errors: Array<{ message?: string } | undefined>;
  type?: "text" | "password" | "email";
  autoComplete?: string;
  pending: boolean;
}) {
  const invalid = errors.length > 0;
  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        name={id}
        type={type}
        autoComplete={autoComplete}
        value={value}
        disabled={pending}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
      <FieldError id={`${id}-error`} errors={errors} />
    </Field>
  );
}
