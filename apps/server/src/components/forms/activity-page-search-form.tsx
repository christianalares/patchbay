import { useForm } from '@tanstack/react-form'
import { useEffect, useRef } from 'react'
import { Icon } from '../icon'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group'
import { Kbd } from '../ui/kbd'

export function ActivityPageSearchForm({
  onChange,
  label = 'Search loaded Activity page',
  placeholder = 'Search tool, client, IP, User-Agent or code…',
  value,
}: {
  onChange: (query: string) => void
  label?: string
  placeholder?: string
  value?: string
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const form = useForm({
    defaultValues: { query: '' },
    listeners: {
      onChange: ({ formApi }) => onChange(formApi.state.values.query),
    },
  })
  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (
        event.key !== '/' ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        !(event.target instanceof HTMLElement) ||
        event.target.closest('input, textarea, select, [role=combobox], [contenteditable=true]')
      ) {
        return
      }

      event.preventDefault()
      searchRef.current?.focus()
    }
    document.addEventListener('keydown', focusSearch)

    return () => document.removeEventListener('keydown', focusSearch)
  }, [])

  return (
    <form className="w-full sm:max-w-sm" onSubmit={(event) => event.preventDefault()}>
      <form.Field name="query">
        {(field) => {
          return (
            <InputGroup className="bg-card">
              <InputGroupAddon>
                <Icon name="search" />
              </InputGroupAddon>
              <InputGroupInput
                ref={searchRef}
                aria-label={label}
                aria-keyshortcuts="/"
                placeholder={placeholder}
                value={value ?? field.state.value}
                maxLength={value === undefined ? undefined : 512}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
              />
              <InputGroupAddon align="inline-end">
                <Kbd title="Press / to focus search">/</Kbd>
              </InputGroupAddon>
            </InputGroup>
          )
        }}
      </form.Field>
    </form>
  )
}
