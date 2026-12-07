import type { ReactNode } from 'react'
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
  action,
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
  action?: ReactNode
}) {
  const invalid = errors.length > 0
  const descriptionId = description ? `${id}-description` : undefined
  const describedBy =
    [descriptionId, invalid ? `${id}-error` : undefined].filter(Boolean).join(' ') || undefined
  const input = (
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
  )

  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {action ? (
        <div className="flex items-center gap-2">
          {input}
          {action}
        </div>
      ) : (
        input
      )}
      {description && <FieldDescription id={descriptionId}>{description}</FieldDescription>}
      <FieldError id={`${id}-error`} errors={errors} />
    </Field>
  )
}
