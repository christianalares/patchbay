import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useRef } from 'react'
import { corners, type PaperTurn, turnPaper } from './paper-turn'

const initialLift = 18

type CornerProps = {
  disabled: boolean
  onTurn: (turn: PaperTurn, gesture: 'drag' | 'click' | 'keyboard') => void
}

export function PaperCorners({ disabled, onTurn }: CornerProps) {
  const cancel = useRef<() => void>(undefined)
  const dragged = useRef(false)

  useLayoutEffect(() => {
    return () => cancel.current?.()
  })

  function grab(event: ReactPointerEvent<HTMLButtonElement>, corner: PaperTurn['corner']) {
    if (event.button !== 0 || !event.isPrimary) {
      return
    }

    dragged.current = false
    const sheet = event.currentTarget.parentElement?.querySelector<HTMLElement>('[data-depth="0"]')
    if (!sheet || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }

    cancel.current?.()
    const turn = turnPaper(sheet, { corner, travel: 0 })
    if (!turn) {
      return
    }

    const { pointerId, clientX, clientY } = event
    const listeners = new AbortController()
    const { signal } = listeners
    let travel = initialLift
    turn.pull(travel)

    function reset() {
      listeners.abort()
      turn?.reset()
      cancel.current = undefined
    }

    // Only the peel follows the pointer. The throw starts on release, and
    // normal vertical scrolling on touch devices cancels the gesture.
    function move(pointer: PointerEvent) {
      if (pointer.pointerId === pointerId) {
        const dx = Math.max(
          0,
          corner === 'left' ? pointer.clientX - clientX : clientX - pointer.clientX,
        )
        const dy = Math.max(0, clientY - pointer.clientY)
        travel = initialLift + Math.hypot(dx, dy)
        turn?.pull(travel)
      }
    }

    function release(pointer: PointerEvent) {
      if (pointer.pointerId !== pointerId) {
        return
      }

      reset()
      if (travel > initialLift + 5) {
        dragged.current = true
        onTurn({ corner, travel }, 'drag')
      }
    }

    cancel.current = reset
    window.addEventListener('pointermove', move, { signal })
    window.addEventListener('pointerup', release, { signal })
    window.addEventListener('pointercancel', reset, { signal })
    window.addEventListener('blur', reset, { signal })
  }

  return corners.map((corner) => {
    return (
      <button
        key={corner}
        type="button"
        className="pb-corner"
        data-corner={corner}
        disabled={disabled}
        aria-label={`Turn to the next skill from the bottom ${corner}`}
        onPointerDown={(event) => grab(event, corner)}
        onClick={(event) => {
          if (!dragged.current || event.detail === 0) {
            const keyboard = event.detail === 0
            onTurn({ corner, travel: keyboard ? 0 : initialLift }, keyboard ? 'keyboard' : 'click')
          }
        }}
      />
    )
  })
}
