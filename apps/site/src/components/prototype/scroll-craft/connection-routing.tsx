import { type ReactNode, useState } from 'react'
import { stripes } from '../hero-art'

const clients = ['Codex', 'Claude Desktop'] as const

const connections = [
  {
    name: 'Notion Work',
    tool: 'Search page titles',
    clients,
    destination: 'Both clients',
    path: 'M 310 78 H 427 C 455 78 457 56 483 56 H 521 C 547 56 552 78 578 78 H 683',
  },
  {
    name: 'GitHub Work',
    tool: 'List pull requests',
    clients: ['Codex'],
    destination: 'Codex',
    path: 'M 310 210 H 683',
  },
  {
    name: 'Work Calendar',
    tool: 'List events',
    clients: ['Claude Desktop'],
    destination: 'Claude Desktop',
    path: 'M 310 342 H 427 C 455 342 457 364 483 364 H 521 C 547 364 552 342 578 342 H 683',
  },
] as const

export function ConnectionRouting() {
  return (
    <figure className="patch-diagram" data-routing>
      <div className="patch-diagram-board">
        <svg aria-hidden="true" viewBox="0 0 980 420" fill="none">
          {connections.map((connection, index) => {
            return (
              <g key={connection.name} data-routing-track>
                <path data-routing-start d={stripes[index]?.path} visibility="hidden" />
                <path data-routing-target d={connection.path} visibility="hidden" />
                <path data-routing-rail d={connection.path} className="patch-rail" />
                <path
                  data-routing-trace
                  d={connection.path}
                  className="patch-trace"
                  pathLength="100"
                />
              </g>
            )
          })}
        </svg>

        <div className="patch-diagram-labels">
          {connections.map(({ name, tool, destination }) => {
            return (
              <div className="patch-diagram-row" key={name}>
                <div>
                  <strong>{name}</strong>
                  <span>{tool}</span>
                </div>
                <strong>{destination}</strong>
              </div>
            )
          })}
        </div>
      </div>
      <figcaption className="patch-diagram-caption">
        <span>Example Workspace</span>
        <span>One MCP endpoint</span>
      </figcaption>
    </figure>
  )
}

export function watchRouting(act: HTMLElement) {
  const diagram = act.querySelector<HTMLElement>('[data-routing]')
  if (!diagram) {
    return
  }

  const tracks = Array.from(diagram.querySelectorAll('[data-routing-track]'), (track) => {
    const start = track.querySelector<SVGPathElement>('[data-routing-start]')
    const target = track.querySelector<SVGPathElement>('[data-routing-target]')
    const rail = track.querySelector<SVGPathElement>('[data-routing-rail]')
    const trace = track.querySelector<SVGPathElement>('[data-routing-trace]')
    if (!start || !target || !rail || !trace) {
      return null
    }

    const startLength = start.getTotalLength()
    const targetLength = target.getTotalLength()
    const points = Array.from({ length: 92 }, (_, point) => {
      const position = point / 91
      return {
        from: start.getPointAtLength(startLength * position),
        to: target.getPointAtLength(targetLength * position),
      }
    })
    return { points, rail, trace, resolved: target.getAttribute('d') ?? '' }
  })

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let lastProgress = -1
  const render = () => {
    const progress = motion.matches ? 1 : Number(act.style.getPropertyValue('--sc-p'))
    if (progress === lastProgress) {
      return
    }

    lastProgress = progress
    const travel = Math.max(0, Math.min(1, (progress - 0.06) / 0.6))
    const eased = travel * travel * (3 - 2 * travel)
    for (const track of tracks) {
      if (!track) {
        continue
      }

      const path =
        travel === 1
          ? track.resolved
          : `M ${track.points
              .map(({ from, to }) => {
                const x = 490 + (from.x - 49.5) * 4.9
                const y = 210 + (from.y - 47.5) * 4.9
                return `${(x + (to.x - x) * eased).toFixed(1)} ${(y + (to.y - y) * eased).toFixed(1)}`
              })
              .join(' L ')}`
      track.rail.setAttribute('d', path)
      track.trace.setAttribute('d', path)
    }

    diagram.dataset.phase = progress >= 0.48 ? 'routes' : 'mark'
    diagram.dataset.scVerifyState = `routing:${Math.round(eased * 100)}:${diagram.dataset.phase}`
    diagram.dataset.scVerifyHold = String(motion.matches || travel === 1)
  }

  const observer = new MutationObserver(render)
  observer.observe(act, { attributes: true, attributeFilter: ['style'] })
  motion.addEventListener('change', render)
  render()
  return () => {
    observer.disconnect()
    motion.removeEventListener('change', render)
  }
}

export function GrantExample({
  heading = 'Try a client.',
  headingId,
  wrapResults,
}: {
  heading?: string
  headingId?: string
  wrapResults?: (results: ReactNode) => ReactNode
} = {}) {
  const [selected, setSelected] = useState<(typeof clients)[number]>('Codex')
  const visible = connections.filter((connection) =>
    connection.clients.some((client) => client === selected),
  )
  const results = (
    <div
      className="patch-example-results"
      data-sc-reveal="up"
      data-sc-reveal-at="0.04 0.40"
      aria-live="polite"
    >
      <div className="patch-results-head">
        <h3>Tools visible to {selected}</h3>
        <span>Example grants</span>
      </div>
      <ul>
        {visible.map(({ name, tool }) => (
          <li key={name}>
            <span>{name}</span>
            <strong>{tool}</strong>
          </li>
        ))}
      </ul>
    </div>
  )

  return (
    <div className="patch-example-layout">
      <div className="patch-example-intro">
        <h2 id={headingId}>{heading}</h2>
        <p>Switch between the two clients to see the tools each one can use.</p>
        <fieldset className="patch-client-picker">
          <legend>Example client</legend>
          {clients.map((client) => {
            return (
              <button
                type="button"
                key={client}
                aria-pressed={selected === client}
                onClick={() => setSelected(client)}
              >
                {client}
              </button>
            )
          })}
        </fieldset>
      </div>
      {wrapResults ? wrapResults(results) : results}
    </div>
  )
}
