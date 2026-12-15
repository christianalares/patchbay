import { useEffect, useRef, useState } from 'react'
import { PatchbayMark } from '../brand'
import chatgpt from '../prototype/scroll-craft/client-marks/chatgpt.png'
import claude from '../prototype/scroll-craft/client-marks/claude.svg'
import github from '../prototype/scroll-craft/provider-marks/github.svg'
import calendar from '../prototype/scroll-craft/provider-marks/google-calendar.svg'
import { track } from './analytics'
import codex from './assets/agents/codex.svg'
import copilot from './assets/agents/copilot.svg'
import cursor from './assets/agents/cursor.svg'
import gemini from './assets/agents/gemini.svg'
import raycast from './assets/agents/raycast.svg'
import vscode from './assets/agents/vscode.svg'
import slack from './assets/slack.svg'
import { useExamplesReady } from './controls'
import './access.css'

const tools = [
  { icon: github, name: 'GitHub Work', action: 'List pull requests' },
  { icon: github, name: 'GitHub Work', action: 'Create a pull request' },
  { icon: slack, name: 'Team Slack', action: 'Search messages' },
  { icon: calendar, name: 'Work Calendar', action: 'List events' },
]

const clients = [
  { name: 'Codex', icon: codex, initial: [true, true, true, false] },
  { name: 'Claude Desktop', icon: claude, initial: [true, false, false, true] },
  { name: 'Cursor', icon: cursor, initial: [true, true, false, false] },
  { name: 'Gemini CLI', icon: gemini, initial: [true, false, true, true] },
  { name: 'GitHub Copilot', icon: copilot, initial: [true, true, false, false] },
  { name: 'ChatGPT', icon: chatgpt, initial: [false, false, true, true] },
  { name: 'Raycast', icon: raycast, initial: [true, false, true, false] },
  { name: 'VS Code', icon: vscode, initial: [true, true, true, false] },
] as const

type Client = (typeof clients)[number]

function Trace({ path, enabled }: { path: string; enabled: boolean }) {
  return (
    <g data-connected={enabled}>
      <path d={path} />
      <path className="pb-wire" pathLength="1" d={path} />
      <path className="pb-packet" pathLength="1" d={path} />
    </g>
  )
}

// Keep path units in CSS pixels. A stretched viewBox with non-scaling strokes
// gives the travelling tips a different length from their tracks in Chromium.
function useTraceSize(initialWidth: number, initialHeight: number) {
  const ref = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ width: initialWidth, height: initialHeight })

  useEffect(() => {
    const svg = ref.current
    if (!svg) {
      return
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect.width && entry.contentRect.height) {
        const { width, height } = entry.contentRect
        setSize({ width, height })
      }
    })
    observer.observe(svg)

    return () => observer.disconnect()
  }, [])

  return { ref, ...size }
}

function Traces({ active, incoming = false }: { active: readonly boolean[]; incoming?: boolean }) {
  const { ref, width, height } = useTraceSize(200, incoming ? clients.length * 50 : 376)

  return (
    <svg
      ref={ref}
      className="pb-traces"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      fill="none"
    >
      {active.map((enabled, index) => {
        const y = ((index + 0.5) * height) / active.length
        const inlet = height / 2 + (y - height / 2) * (incoming ? 0.12 : 0.16)
        const start = incoming ? y : inlet
        const end = incoming ? inlet : y
        const path = `M0 ${start} C${width * 0.56} ${start} ${width * 0.44} ${end} ${width} ${end}`
        return <Trace key={y} path={path} enabled={enabled} />
      })}
    </svg>
  )
}

// On phones the two banks face each other. Each row has its own lane to the hub.
function MobileInputs({ selected }: { selected: Client }) {
  const rows = clients.length / 2
  const { ref, width, height } = useTraceSize(76, rows * 50 + 36)
  return (
    <svg
      ref={ref}
      className="pb-bank"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      fill="none"
    >
      {clients.map((client, index) => {
        const row = Math.floor(index / 2)
        const left = index % 2 === 0
        const x = left ? 0 : width
        const y = row * 50 + 25
        const lane = width * (0.5 + (left ? -1 : 1) * (row + 0.5) * (0.3 / rows))
        const path = `M${x} ${y} Q${lane} ${y} ${lane} ${y + 22} V${height}`
        return <Trace key={client.name} path={path} enabled={client === selected} />
      })}
    </svg>
  )
}

export function Access() {
  const ready = useExamplesReady()
  const [selected, select] = useState<Client>(clients[0])
  const [grants, setGrants] = useState<Partial<Record<Client['name'], boolean[]>>>({})
  const enabled = grants[selected.name] ?? selected.initial
  const count = enabled.filter(Boolean).length

  function toggle(index: number) {
    setGrants({
      ...grants,
      [selected.name]: enabled.map((on, id) => (id === index ? !on : on)),
    })
  }

  return (
    <section
      className="pb-access"
      id="access"
      data-section="access"
      aria-labelledby="access-title"
      data-sc-act="flow"
    >
      <div className="pb-width">
        <div className="pb-access-copy" data-sc-copy="">
          <h2 id="access-title">Different agents, different access.</h2>
          <p>
            Let one agent open pull requests and another just read&nbsp;them. Try changing the
            permissions for each example client.
          </p>
        </div>
        <div className="pb-wiring">
          <fieldset disabled={!ready} className="pb-clients" aria-label="Example clients">
            {clients.map((client) => {
              return (
                <button
                  key={client.name}
                  data-track="demo_client"
                  data-client={client.name}
                  type="button"
                  aria-pressed={client === selected}
                  onClick={() => select(client)}
                >
                  <img loading="lazy" src={client.icon} width="22" height="22" alt="" />
                  {client.name}
                </button>
              )
            })}
          </fieldset>
          <div className="pb-inputs">
            <Traces active={clients.map((client) => client === selected)} incoming />
            <MobileInputs selected={selected} />
          </div>
          <div className="pb-hub">
            <div key={selected.name + enabled.join('')} data-receiving={ready}>
              <PatchbayMark />
            </div>
          </div>
          <div className="pb-outputs">
            <Traces active={enabled} />
          </div>
          <fieldset
            disabled={!ready}
            className="pb-permissions"
            aria-label={`Example tools for ${selected.name}`}
          >
            {tools.map(({ name, action, icon }, index) => {
              return (
                <label key={action}>
                  <img width="24" height="24" src={icon} alt="" />
                  <span>
                    <span className="pb-connection">{name}</span>
                    <strong>{action}</strong>
                  </span>
                  <input
                    type="checkbox"
                    checked={enabled[index] ?? false}
                    onChange={(event) => {
                      track('demo_permission', {
                        client: selected.name,
                        connection: name,
                        tool: action,
                        enabled: event.currentTarget.checked,
                      })
                      toggle(index)
                    }}
                  />
                </label>
              )
            })}
          </fieldset>
        </div>
        <p className="pb-summary" aria-live="polite" aria-atomic="true">
          {selected.name} can use{' '}
          <strong>
            {count} of {tools.length}
          </strong>{' '}
          tools
        </p>
      </div>
    </section>
  )
}
