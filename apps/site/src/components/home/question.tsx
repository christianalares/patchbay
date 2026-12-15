import { type MouseEvent, type ReactNode, useRef } from 'react'
import { track } from './analytics'

export function Question({ question, answer }: { question: string; answer: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const movement = useRef<Animation | null>(null)

  function toggle(event: MouseEvent<HTMLElement>) {
    const details = event.currentTarget.closest('details')
    const content = panel.current
    if (!details || !content) {
      return
    }

    const opening = !details.open || details.hasAttribute('data-closing')
    track(opening ? 'faq_open' : 'faq_close', { question })
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }

    event.preventDefault()
    // Keep the native disclosure open until its exit finishes. When the user
    // reverses direction, resume at the current frame instead of jumping.
    const height = details.open ? content.getBoundingClientRect().height : 0
    const opacity = details.open ? getComputedStyle(content).opacity : '0'
    movement.current?.cancel()
    details.open = true
    details.toggleAttribute('data-closing', !opening)

    const animation = content.animate(
      [
        { height: `${height}px`, opacity },
        { height: opening ? `${content.scrollHeight}px` : '0px', opacity: opening ? 1 : 0 },
      ],
      {
        duration: opening ? 380 : 270,
        easing: opening ? 'cubic-bezier(.2,.8,.2,1)' : 'cubic-bezier(.4,0,.2,1)',
      },
    )
    movement.current = animation
    animation.onfinish = () => {
      if (movement.current === animation) {
        details.open = opening
        details.removeAttribute('data-closing')
        movement.current = null
      }
    }
  }

  return (
    <details>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: The native summary dispatches click for Enter, Space and pointer activation. */}
      <summary onClick={toggle}>
        {question}
        <span aria-hidden="true" />
      </summary>
      <div className="pb-answer" ref={panel}>
        <p>{answer}</p>
      </div>
    </details>
  )
}
