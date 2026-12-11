import { useEffect, useRef } from 'react'
import connected from './patchbay-connected.jpg'
import './patch-story.css'

export function StoryDevice() {
  return (
    <figure className="patch-story-device" aria-hidden="true">
      <img src={connected} width="1561" height="1008" alt="" fetchPriority="high" />
      <span className="patch-story-outlet" data-story-outlet />
    </figure>
  )
}

export function StoryDock() {
  return (
    <span className="patch-story-dock" data-story-dock aria-hidden="true">
      <i />
    </span>
  )
}

export function StoryInputs() {
  return (
    <section
      className="patch-story-chapter patch-story-inputs"
      id="routing"
      aria-labelledby="routing-heading"
    >
      <StoryDock />
      <div className="patch-container patch-story-inputs-layout">
        <div>
          <h2 id="routing-heading">Bring your tools together.</h2>
          <p>
            Patchbay gives the agents you use a place to find the tools and skills you give them.
          </p>
        </div>
        <dl className="patch-story-sources">
          <div>
            <dt>Apps</dt>
            <dd>Connect services such as GitHub, Notion, and your calendar.</dd>
          </div>
          <div>
            <dt>MCP servers</dt>
            <dd>Add the tools from a server you already use.</dd>
          </div>
          <div>
            <dt>Skills</dt>
            <dd>Keep reusable instructions ready to sync to your agents.</dd>
          </div>
        </dl>
      </div>
    </section>
  )
}

export function StoryCable() {
  const svgRef = useRef<SVGSVGElement>(null)
  const routeRef = useRef<SVGPathElement>(null)
  const pulseRef = useRef<SVGUseElement>(null)

  useEffect(() => {
    const svg = svgRef.current
    const route = routeRef.current
    const pulse = pulseRef.current
    const root = svg?.parentElement
    const source = root?.querySelector<HTMLElement>('[data-story-outlet]')
    const intro = root?.querySelector<HTMLElement>('.patch-scroll-track')
    const docks = Array.from(root?.querySelectorAll<HTMLElement>('[data-story-dock]') ?? [])
    if (!svg || !root || !source || !intro || !route || !pulse || !docks.length) {
      return
    }

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let readHead: number | undefined

    function draw() {
      frame = 0
      if (!svg || !root || !source || !intro || !route || !pulse) {
        return
      }

      const introProgress = Number(intro.dataset.revealProgress ?? 1)
      svg.style.opacity = String(Math.max(0, Math.min(1, (introProgress - 0.83) / 0.15)))
      if (introProgress <= 0.83) {
        readHead = undefined
        return
      }

      const bounds = root.getBoundingClientRect()
      const origin = source.getBoundingClientRect()
      const first = { x: origin.left - bounds.left, y: origin.top - bounds.top }
      const points = docks.map((element) => {
        const rect = element.getBoundingClientRect()
        return {
          x: rect.left + rect.width / 2 - bounds.left,
          y: rect.top + rect.height / 2 - bounds.top,
        }
      })

      svg.setAttribute('viewBox', `0 0 ${bounds.width} ${bounds.height}`)
      const firstBend = points.map(({ x, y }, index) => {
        const prev = points[index - 1] ?? first
        const reach = (y - prev.y) * 0.44
        const lead = index === 0 ? Math.min(42, bounds.width * 0.05) : 0
        return `C ${prev.x + lead} ${prev.y + reach} ${x} ${y - reach} ${x} ${y}`
      })
      route.setAttribute('d', `M ${first.x} ${first.y} ${firstBend.join(' ')}`)
      const photoWidth = source.parentElement?.clientWidth ?? 0
      svg.style.setProperty('--patch-wire-size', `${Math.max(8, photoWidth * 0.031)}px`)
      const target = window.innerHeight * 0.57 - bounds.top
      readHead ??= target
      if (Math.abs(target - readHead) < 0.8 || motion.matches) {
        readHead = target
      } else {
        readHead += (target - readHead) * 0.2
        schedule()
      }

      for (const [index, port] of docks.entries()) {
        const point = points[index]
        port.toggleAttribute(
          'data-connected',
          Boolean(point && (motion.matches || point.y <= readHead)),
        )
      }
      if (motion.matches || readHead < first.y || readHead > (points.at(-1)?.y ?? 0)) {
        pulse.style.opacity = '0'
        return
      }

      const length = route.getTotalLength()
      let low = 0
      let high = length
      for (let iteration = 0; iteration < 16; iteration++) {
        const middle = (low + high) / 2
        if (route.getPointAtLength(middle).y < readHead) {
          low = middle
        } else {
          high = middle
        }
      }
      pulse.style.opacity = '1'
      pulse.setAttribute('stroke-dasharray', `30 ${length + 30}`)
      pulse.setAttribute('stroke-dashoffset', String(15 - high))
    }

    function schedule() {
      if (!frame) {
        frame = window.requestAnimationFrame(draw)
      }
    }

    const resize = new ResizeObserver(schedule)
    const reveal = new MutationObserver(schedule)
    resize.observe(root)
    reveal.observe(intro, { attributes: true, attributeFilter: ['data-reveal-progress'] })
    window.addEventListener('scroll', schedule, { passive: true })
    motion.addEventListener('change', schedule)
    schedule()

    return () => {
      window.cancelAnimationFrame(frame)
      resize.disconnect()
      reveal.disconnect()
      window.removeEventListener('scroll', schedule)
      motion.removeEventListener('change', schedule)
    }
  }, [])

  return (
    <svg
      className="patch-story-cable"
      ref={svgRef}
      aria-hidden="true"
      fill="none"
      preserveAspectRatio="none"
    >
      <defs>
        <path id="patch-story-wire" ref={routeRef} />
      </defs>
      <use href="#patch-story-wire" className="patch-story-cable-shadow" />
      <use href="#patch-story-wire" className="patch-story-cable-jacket" />
      <use href="#patch-story-wire" className="patch-story-cable-reflection" />
      <use href="#patch-story-wire" className="patch-story-cable-pulse" ref={pulseRef} />
    </svg>
  )
}
