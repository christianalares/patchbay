import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { useState } from 'react'
import { EdgeLight, PatchbayMark, SignalPulse } from '../../components/prototype/hero-art'

if (import.meta.env.DEV) {
  await import('../../components/prototype/hero-prototype.css')
}

export const Route = createFileRoute('/prototype/hero')({
  validateSearch: (search): { variant: 'compare' | 'pulse' | 'edge' } => {
    const { variant } = search
    return { variant: variant === 'pulse' || variant === 'edge' ? variant : 'compare' }
  },
  beforeLoad: () => {
    if (!import.meta.env.DEV) {
      throw notFound()
    }
  },
  head: () => ({ meta: [{ title: 'Patchbay · Hero studies' }] }),
  component: HeroPrototype,
})

const treatments = [
  {
    id: 'pulse',
    title: 'Signal pulse',
    description: 'Light travels through each stripe.',
    Art: SignalPulse,
  },
  {
    id: 'edge',
    title: 'Edge light',
    description: 'A moving light catches the raised edges.',
    Art: EdgeLight,
  },
] as const

const views = [{ id: 'compare', title: 'Compare' }, ...treatments] as const

function HeroPrototype() {
  const { variant } = Route.useSearch()
  const [replay, setReplay] = useState(0)
  const visible = treatments.filter(
    (treatment) => variant === 'compare' || variant === treatment.id,
  )

  return (
    <main className="hero-prototype">
      <header className="hero-prototype-header">
        <div className="hero-prototype-brand">
          <PatchbayMark />
          <span>Patchbay</span>
        </div>
        <span className="hero-prototype-label">Hero studies</span>
      </header>

      <div className="hero-prototype-content">
        <div className="hero-prototype-intro">
          <h1>
            One MCP endpoint.
            <br />
            Different tools for each client.
          </h1>
        </div>

        <div className="hero-prototype-controls">
          <nav aria-label="Hero treatment">
            {views.map((view) => {
              return (
                <Link
                  key={view.id}
                  to="/prototype/hero"
                  search={{ variant: view.id }}
                  aria-current={variant === view.id ? 'page' : undefined}
                  resetScroll={false}
                >
                  {view.title}
                </Link>
              )
            })}
          </nav>
          <button
            type="button"
            className="hero-prototype-replay"
            onClick={() => setReplay(replay + 1)}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
              <path d="M4 10a6 6 0 1 1 2 4.5M4 5v5h5" />
            </svg>
            Replay
          </button>
        </div>

        <div key={`${variant}-${replay}`} className="hero-prototype-studies" data-view={variant}>
          {visible.map(({ id, title, description, Art }) => {
            return (
              <figure key={id} className="hero-prototype-study">
                <div className="hero-prototype-stage" data-treatment={id}>
                  <Art />
                </div>
                <figcaption>
                  <h2>{title}</h2>
                  <p>{description}</p>
                </figcaption>
              </figure>
            )
          })}
        </div>
      </div>
    </main>
  )
}
