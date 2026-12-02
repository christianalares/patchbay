import { Field, FieldDescription, FieldError, FieldLabel } from '../ui/field'
import { Input } from '../ui/input'

export function OwnerInput({
  id,
  label,
  value,
  onChange,
  onBlur,
  errors,
  type = 'text',
  autoComplete,
  pending,
  description,
  placeholder,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  onBlur: () => void
  errors: Array<{ message?: string } | undefined>
  type?: 'text' | 'password' | 'email'
  autoComplete?: string
  pending: boolean
  description?: string
  placeholder?: string
}) {
  const invalid = errors.length > 0
  const descriptionId = description ? `${id}-description` : undefined
  const describedBy =
    [descriptionId, invalid ? `${id}-error` : undefined].filter(Boolean).join(' ') || undefined

  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        name={id}
        type={type}
        autoComplete={autoComplete}
        value={value}
        placeholder={placeholder}
        disabled={pending}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
      {description && <FieldDescription id={descriptionId}>{description}</FieldDescription>}
      <FieldError id={`${id}-error`} errors={errors} />
    </Field>
  )
}
