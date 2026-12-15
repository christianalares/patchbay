import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { track } from './analytics'
import './client-picker.css'

type PickerProps = {
  choices: readonly { name: string; icon: string; readOnly: boolean }[]
  selected: number
  choose: (index: number) => void
  disabled: boolean
}

export function ClientPicker({ choices, selected, choose, disabled }: PickerProps) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [active, setActive] = useState<number | null>(null)
  const [above, setAbove] = useState(false)
  const expanded = active !== null

  useEffect(() => {
    if (!expanded) {
      return
    }

    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !trigger.current?.parentElement?.contains(event.target)) {
        setActive(null)
      }
    }

    track('demo_picker', { open: true })
    document.addEventListener('pointerdown', dismiss, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      track('demo_picker', { open: false })
    }
  }, [expanded])

  function show(index: number) {
    const box = trigger.current?.getBoundingClientRect()
    setAbove(Boolean(box && box.bottom + 120 > window.innerHeight && box.top > 120))
    setActive(index)
    trigger.current?.focus({ preventScroll: true })
  }

  function commit(index: number) {
    choose(index)
    setActive(null)
    trigger.current?.focus({ preventScroll: true })
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    const last = choices.length - 1
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const delta = event.key === 'ArrowDown' ? 1 : -1
        show(active === null ? selected : (active + delta + choices.length) % choices.length)
        break
      }
      case 'Enter':
      case ' ':
        if (!expanded) {
          return
        }
        commit(active)
        break
      case 'Home':
        show(0)
        break
      case 'End':
        show(last)
        break
      case 'Escape':
        if (!expanded) {
          return
        }
        setActive(null)
        break
      case 'Tab':
        setActive(null)
        return
      default: {
        if (event.key.length !== 1 || event.metaKey || event.ctrlKey) {
          return
        }

        const index = choices.findIndex(({ name }) => {
          return name.toLowerCase().startsWith(event.key.toLowerCase())
        })
        if (index >= 0) {
          show(index)
        }
      }
    }
    event.preventDefault()
  }

  return (
    <div className="pb-picker">
      <button
        type="button"
        ref={trigger}
        role="combobox"
        disabled={disabled}
        aria-label="Example AI client"
        aria-haspopup="listbox"
        aria-expanded={expanded}
        aria-controls={id}
        aria-activedescendant={expanded ? `${id}-${active}` : undefined}
        onKeyDown={navigate}
        onBlur={() => setActive(null)}
        onClick={() => {
          if (expanded) {
            setActive(null)
          } else {
            show(selected)
          }
        }}
      >
        <img src={choices[selected]?.icon} width="21" height="21" alt="" />
        {choices[selected]?.name}
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d="M1 4L6 9L11 4" />
        </svg>
      </button>
      <div
        id={id}
        role="listbox"
        aria-label="Example AI clients"
        data-above={above}
        aria-hidden={!expanded}
      >
        {choices.map(({ name, icon, readOnly }, index) => {
          return (
            <button
              type="button"
              role="option"
              id={`${id}-${index}`}
              key={name}
              tabIndex={-1}
              aria-selected={selected === index}
              data-current={active === index}
              onPointerMove={() => setActive(index)}
              disabled={!expanded}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => commit(index)}
            >
              <img src={icon} width="18" height="18" alt="" />
              {name}
              {readOnly && <span>Read only</span>}
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <path d="M2 8l4 4 8-8" />
              </svg>
            </button>
          )
        })}
      </div>
    </div>
  )
}
