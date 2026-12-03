import type { ComponentProps } from 'react'
import { Field, FieldLabel } from '../ui/field'
import { RadioGroupItem } from '../ui/radio-group'

export function RadioChoiceCard({
  id,
  value,
  label,
  'aria-describedby': descriptionId,
}: Pick<ComponentProps<typeof RadioGroupItem>, 'value' | 'aria-describedby'> & {
  id: string
  label: string
}) {
  return (
    <FieldLabel
      htmlFor={id}
      className="cursor-pointer transition-colors has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 not-has-[:disabled,:focus-visible]:hover:border-foreground/30"
    >
      <Field orientation="horizontal">
        <RadioGroupItem id={id} value={value} aria-describedby={descriptionId} />
        <span>{label}</span>
      </Field>
    </FieldLabel>
  )
}
