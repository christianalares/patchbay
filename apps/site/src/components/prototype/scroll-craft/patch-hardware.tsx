import { type ReactNode, useState } from 'react'
import { PatchbayMark } from '../hero-art'
import { GrantExample } from './connection-routing'
import device from './patchbay-connected.jpg'
import { PhysicalCable } from './physical-cable'
import github from './provider-marks/github.svg'
import calendar from './provider-marks/google-calendar.svg'
import notion from './provider-marks/notion.svg'
import socket from './socket.png'
import { studioFilterChannels, studioFilterId, studioFilterValues } from './studio-color'
import './patch-hardware.css'
import './tool-call-demo.css'

export const patchbayDashboard = 'https://app.patchbay.dev/login'

// Trace the photographed rails from their curved ends back toward the three ports.
const outboundRails = [
  'M777 418 H920 C1029 418 1105 349 1104 262 C1105 166 1014 80 898 80 H625 C557 80 511 111 506 178 L467 557',
  'M777 344 H884 C959 344 1007 300 1007 246 C1008 190 961 142 894 141 H677 C626 142 593 161 591 217 L572 558',
  'M777 274 H869 C896 274 914 256 914 237 C914 216 893 207 872 206 H735 C702 206 679 222 677 249 L674 556',
]

export function HardwareHero({ studio = false }: { studio?: boolean }) {
  return (
    <figure className="patch-bench-device" aria-hidden="true">
      {studio && (
        <svg className="patch-scroll-paths" aria-hidden="true" focusable="false">
          <filter id={studioFilterId} colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values={studioFilterChannels} />
            <feColorMatrix type="matrix" values={studioFilterValues} />
          </filter>
        </svg>
      )}
      <img
        src={device}
        width="1561"
        height="1008"
        alt=""
        fetchPriority="high"
        data-dock-logo
        style={studio ? { filter: `url(#${studioFilterId})` } : undefined}
      />
      {studio && (
        <svg
          className="patch-device-signals"
          viewBox="0 0 1561 1008"
          aria-hidden="true"
          focusable="false"
        >
          {outboundRails.map((rail) => (
            <g key={rail}>
              <path className="patch-signal-reflection" d={rail} pathLength={1} />
              <path className="patch-signal-core" d={rail} pathLength={1} />
            </g>
          ))}
        </svg>
      )}
      <span data-cable-source />
    </figure>
  )
}

function InputSocket({ live = false }: { live?: boolean }) {
  return (
    <div
      className={live ? 'patch-live-fitting patch-live-fitting--in' : 'patch-bench-socket'}
      aria-hidden="true"
      data-live-input={live || undefined}
      data-cable-input={!live || undefined}
    >
      <img src={socket} alt="" width="448" height="350" />
      <i className="patch-bench-indicator" />
      <span className="patch-bench-contact">
        <i />
        <i />
        <i />
        <i />
      </span>
    </div>
  )
}

function CableOutput() {
  return (
    <div className="patch-live-fitting patch-live-fitting--out" data-live-output aria-hidden="true">
      <img src={socket} alt="" width="448" height="350" />
    </div>
  )
}

function HardwareBox({ children, output = false }: { children: ReactNode; output?: boolean }) {
  return (
    <div className="patch-bench-module patch-tool-box" data-tool-box>
      <div className="patch-panel-top" data-panel-top aria-hidden="true" />
      <InputSocket live />
      {output && <CableOutput />}
      <div className="patch-tool-glass">
        <div className="patch-tool-backlight" data-tool-backlight aria-hidden="true" />
        {children}
      </div>
    </div>
  )
}

function FeatureModule({
  live,
  studio,
  children,
}: {
  live: boolean
  studio: boolean
  children: ReactNode
}) {
  if (studio) {
    return <HardwareBox output>{children}</HardwareBox>
  }

  return (
    <div className="patch-bench-module">
      <div className="patch-bench-face">{children}</div>
      <InputSocket live={live} />
      {live && <CableOutput />}
    </div>
  )
}

const pullRequests = [
  { number: 42, title: 'Add a workspace activity view' },
  { number: 39, title: 'Fix connection search when filters are cleared' },
]

function ToolCallDemo() {
  return (
    <section
      className="patch-bench-chapter patch-tool-demo"
      id="routing"
      aria-labelledby="patch-tool-heading"
    >
      <div className="patch-container patch-bench-layout">
        <div className="patch-bench-copy">
          <h2 id="patch-tool-heading">Follow a tool call.</h2>
          <p>Patchbay sends your agent’s request to GitHub Work, then passes the results back.</p>
        </div>
        <HardwareBox output>
          <div className="patch-tool-display">
            <div className="patch-tool-request">
              <span className="patch-tool-label">Example request</span>
              <p>Show me our open pull requests.</p>
            </div>
            <div className="patch-tool-route">
              <img src={github} alt="" width="17" height="17" />
              <strong>GitHub Work</strong>
              <span>List pull requests</span>
            </div>
            <div className="patch-tool-response">
              <h3 className="patch-tool-label">2 open pull requests</h3>
              <ul>
                {pullRequests.map(({ number, title }) => (
                  <li key={number}>
                    <span>#{number}</span>
                    <span>{title}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </HardwareBox>
      </div>
    </section>
  )
}

const sources = [
  { mark: notion, name: 'Notion Work', tool: 'Search page titles' },
  { mark: github, name: 'GitHub Work', tool: 'List pull requests' },
  { mark: calendar, name: 'Work Calendar', tool: 'List events' },
]

const skills = [
  {
    name: 'review-a-change',
    description: 'Review a branch before it ships.',
    steps: [
      'Read the diff and the issue that explains the change.',
      'Check for regressions and missing verification.',
      'Report findings with file and line references.',
    ],
  },
  {
    name: 'plan-a-release',
    description: 'Turn completed work into a release plan.',
    steps: [
      'Collect the changes since the last release.',
      'Flag migration steps and compatibility changes.',
      'Write the verification and rollback steps.',
    ],
  },
  {
    name: 'write-release-notes',
    description: 'Explain what changed in terms readers use.',
    steps: [
      'Group changes by the problem they solve.',
      'Describe what users can do now.',
      'Call out any action required after updating.',
    ],
  },
]

function SkillLibrary() {
  const [selected, setSelected] = useState(0)

  return (
    <div className="patch-bench-library">
      <fieldset className="patch-bench-library-nav" aria-label="Example skills">
        {skills.map(({ name }, index) => (
          <button
            key={name}
            type="button"
            aria-pressed={index === selected}
            onClick={() => setSelected(index)}
          >
            <span aria-hidden="true">⌘</span>
            {name}
          </button>
        ))}
      </fieldset>
      <div className="patch-bench-skill" aria-live="polite">
        {skills.map(({ name, description, steps }, index) => (
          <div className="patch-bench-skill-panel" key={name} aria-hidden={index !== selected}>
            <h3>{description}</h3>
            <ol>
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </div>
  )
}

export function HardwareChapters({
  live = false,
  studio = false,
}: {
  live?: boolean
  studio?: boolean
}) {
  return (
    <>
      {studio && <ToolCallDemo />}
      <section
        className="patch-bench-chapter patch-bench-chapter--connections"
        id={studio ? 'connections' : 'routing'}
        aria-labelledby="patch-bench-connections"
      >
        <div className="patch-container patch-bench-layout">
          <div className="patch-bench-copy">
            <h2 id="patch-bench-connections">Bring your tools together.</h2>
            <p>
              Give each app or MCP server a named Connection. Your agent can reach the tools you
              share through Patchbay.
            </p>
          </div>
          <FeatureModule live={live} studio={studio}>
            <div className="patch-bench-panel-header">
              <span>Connections</span>
              <span>Example Workspace</span>
            </div>
            <ul className="patch-bench-sources">
              {sources.map(({ mark, name, tool }) => (
                <li key={name}>
                  <span className="patch-bench-source-mark" aria-hidden="true">
                    <img src={mark} width="18" height="18" alt="" />
                  </span>
                  <div>
                    <strong>{name}</strong>
                    <span>{tool}</span>
                  </div>
                  <i className="patch-bench-status" aria-hidden="true" />
                </li>
              ))}
            </ul>
          </FeatureModule>
        </div>
      </section>

      <section
        className="patch-bench-chapter patch-bench-chapter--skills"
        id="skills"
        aria-labelledby="patch-bench-skills"
      >
        <div className="patch-container patch-bench-layout">
          <div className="patch-bench-copy">
            <h2 id="patch-bench-skills">Keep your playbook close.</h2>
            <p>
              Store the instructions your agents use for repeatable work. Choose which skills each
              client can access.
            </p>
          </div>
          <FeatureModule live={live} studio={studio}>
            <div className="patch-bench-panel-header">
              <span>Skills library</span>
              <span>Example skills</span>
            </div>
            <SkillLibrary />
          </FeatureModule>
        </div>
      </section>

      <section
        className="patch-bench-chapter patch-bench-chapter--clients"
        id="example"
        aria-labelledby="patch-bench-clients"
      >
        {studio ? (
          <div className="patch-container">
            <GrantExample
              heading="Give each client its own access."
              headingId="patch-bench-clients"
              wrapResults={(results) => <HardwareBox>{results}</HardwareBox>}
            />
          </div>
        ) : (
          <div className="patch-container patch-bench-module">
            <div className="patch-bench-face">
              <GrantExample
                heading="Give each client its own access."
                headingId="patch-bench-clients"
              />
            </div>
            <InputSocket live={live} />
          </div>
        )}
      </section>

      <section className="patch-bench-close patch-container" aria-labelledby="patch-bench-close">
        <PatchbayMark />
        <h2 id="patch-bench-close">Ready to patch in?</h2>
        <a className="patch-link patch-action" href={patchbayDashboard}>
          Open Patchbay <span aria-hidden="true">↗</span>
        </a>
      </section>
      {!live && <PhysicalCable />}
    </>
  )
}
