import { lazy, Suspense, useEffect, useRef } from 'react'
import { PatchbayMark, stripes } from '../hero-art'
import { ConnectionRouting, GrantExample, watchRouting } from './connection-routing'
import { LogoReveal } from './logo-reveal'
import { patchbayDashboard as dashboard, HardwareChapters, HardwareHero } from './patch-hardware'
import { StoryCable, StoryDevice, StoryDock, StoryInputs } from './patch-story'
import hardware from './patchbay-hardware.webp'
import { ScrollLogoReveal } from './scroll-logo-reveal'
import engineCss from './vendor/scrollcraft.css.txt?raw'
import engineSource from './vendor/scrollcraft.js.txt?raw'
import './scroll-landing.css'
import './live-hardware.css'

const mark = stripes.map(({ path }) => `<path d="${path}"/>`).join('')
const favicon = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="11.5 9.5 76 76" fill="none" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"><style>path{stroke:#151516}@media(prefers-color-scheme:dark){path{stroke:#f4f4f4}}</style>${mark}</svg>`)}`

export const scrollLandingHead = {
  meta: [
    { title: 'Patchbay · Give your agent more to work with' },
    {
      name: 'description',
      content:
        'Connect apps and MCP servers, manage your skills, and decide what each agent can use.',
    },
  ],
  links: [{ rel: 'icon', href: favicon, type: 'image/svg+xml' }],
  styles: [{ children: engineCss }],
}

type ScrollCraftWindow = Window & {
  ScrollCraft?: { mount(root: HTMLElement): { destroy(): void } }
}

const LiveHardwareIntro = lazy(() =>
  import('./live-hardware-intro').then(({ LiveHardwareIntro }) => ({ default: LiveHardwareIntro })),
)

export function ScrollLanding({
  intro,
  variant,
  panelLight,
  panelGlass,
}: {
  intro: 'hardware' | 'draw' | undefined
  variant: 'story' | 'hardware' | 'live' | 'studio' | undefined
  panelLight: 'blue' | 'warm'
  panelGlass: 'reeded' | 'satin'
}) {
  const drawIntro = intro === 'draw'
  const showHardware = !drawIntro
  const story = variant === 'story'
  const studio = variant === 'studio'
  const live = variant === 'live' || studio
  const hardwareStory = variant === 'hardware' || live
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const page = root.current
    if (!page || live) {
      return
    }

    const browser: ScrollCraftWindow = window
    const previous = browser.ScrollCraft
    const script = document.createElement('script')
    script.textContent = engineSource
    document.head.append(script)

    const engine = browser.ScrollCraft
    const instance = engine?.mount(page)
    const act = page.querySelector<HTMLElement>('[data-routing-act]')
    const stopRouting = instance && act ? watchRouting(act) : undefined

    return () => {
      stopRouting?.()
      instance?.destroy()
      script.remove()
      if (browser.ScrollCraft === engine) {
        if (previous) {
          browser.ScrollCraft = previous
        } else {
          delete browser.ScrollCraft
        }
      }
    }
  }, [live])

  const header = (
    <header className="patch-site-header patch-container">
      <a className="patch-wordmark" href="#top" aria-label="Patchbay home">
        <PatchbayMark />
        Patchbay
      </a>
      <nav aria-label="Page">
        <a className="patch-nav-example" href="#routing">
          How it works
        </a>
        <a className="patch-link" href={dashboard}>
          Open Patchbay <span aria-hidden="true">↗</span>
        </a>
      </nav>
    </header>
  )

  const opening = (
    <>
      {!studio && header}
      <section className="patch-hero" data-sc-act="flow" aria-labelledby="patch-heading">
        {showHardware && (
          <div className="patch-hero-field" data-sc-parallax="-0.42" aria-hidden="true" />
        )}
        <div className="patch-container patch-hero-layout">
          <div className="patch-hero-copy">
            <h1 id="patch-heading">
              Give your agent
              <br className="patch-wide-break" /> more to work with.
            </h1>
            <p>
              Connect apps and MCP servers, manage your skills, and decide what each agent can use.
            </p>
            <a className="patch-link patch-action" href={dashboard}>
              Open Patchbay <span aria-hidden="true">↗</span>
            </a>
          </div>
          {story && <StoryDevice />}
          {hardwareStory && <HardwareHero studio={studio} />}
          {showHardware && !story && !hardwareStory && (
            <div className="patch-hero-art" aria-hidden="true">
              <div className="patch-hero-instrument" data-sc-parallax="0.22">
                <img src={hardware} alt="" width="1120" height="1040" fetchPriority="high" />
              </div>
              <div className="patch-hero-reticle" data-sc-parallax="0.53" />
            </div>
          )}
        </div>
        <div className="patch-hero-rule patch-container" aria-hidden="true" />
      </section>
    </>
  )

  return (
    <div
      className={`patch-landing${drawIntro ? ' patch-landing--reveal' : live ? ' patch-landing--hardware patch-landing--live' : variant ? ` patch-landing--${variant}` : ''}${studio ? ' patch-landing--studio' : ''}`}
      id="top"
      data-panel-light={studio ? panelLight : undefined}
      data-panel-glass={studio ? panelGlass : undefined}
      ref={root}
    >
      {drawIntro && <LogoReveal />}
      {studio && (
        <>
          <a className="patch-skip-link patch-link" href="#patch-main">
            Skip to content
          </a>
          {header}
        </>
      )}
      <main id={studio ? 'patch-main' : undefined} tabIndex={studio ? -1 : undefined}>
        {studio ? (
          <>
            <div className="patch-scroll-frame" data-studio-hero>
              <div className="patch-scroll-content">{opening}</div>
            </div>
            <Suspense fallback={null}>
              <LiveHardwareIntro studio />
            </Suspense>
          </>
        ) : live ? (
          <Suspense fallback={opening}>
            <LiveHardwareIntro>{opening}</LiveHardwareIntro>
          </Suspense>
        ) : intro === undefined ? (
          <ScrollLogoReveal dockLogo={hardwareStory}>{opening}</ScrollLogoReveal>
        ) : (
          opening
        )}

        {hardwareStory ? (
          <HardwareChapters live={live} studio={studio} />
        ) : (
          <>
            {story ? (
              <StoryInputs />
            ) : (
              <section
                className="patch-routing"
                id="routing"
                data-sc-act="pin"
                data-sc-span="2.05"
                data-routing-act
                aria-labelledby="routing-heading"
              >
                <div className="patch-routing-stage" data-sc-stage>
                  <div className="patch-container patch-routing-layout">
                    <h2 id="routing-heading">
                      One endpoint.
                      <br />
                      Different access.
                    </h2>
                    <ConnectionRouting />
                  </div>
                </div>
              </section>
            )}

            <section
              className={`patch-lab${story ? ' patch-story-chapter' : ''}`}
              id="example"
              data-sc-act="flow"
              aria-label="Try example grants"
            >
              {story && <StoryDock />}
              <div className="patch-container">
                <GrantExample />
              </div>
            </section>

            <section
              className={`patch-close${story ? ' patch-story-chapter' : ''}`}
              data-sc-act="flow"
              aria-labelledby="close-heading"
            >
              {story && <StoryDock />}
              <div
                className="patch-container patch-close-content"
                data-sc-in=""
                data-sc-stagger="55"
              >
                <h2 id="close-heading">Connect your tools.</h2>
                <a className="patch-link patch-action" href={dashboard}>
                  Open Patchbay <span aria-hidden="true">↗</span>
                </a>
              </div>
            </section>
          </>
        )}
      </main>
      <footer className="patch-footer patch-container">
        <a className="patch-wordmark" href="#top" aria-label="Patchbay home">
          <PatchbayMark /> Patchbay
        </a>
        <a href="#routing">How it works</a>
      </footer>
      {story && <StoryCable />}
    </div>
  )
}
