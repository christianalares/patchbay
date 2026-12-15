import { useState } from 'react'
import { PatchbayMark } from '../brand'
import { track } from './analytics'
import { ClientPicker } from './client-picker'
import { ReplayIcon } from './controls'
import { clients, type Example, type Step } from './examples'
import './session.css'

function Outcome({ step, locked }: { step: Step; locked: boolean }) {
  return (
    <li className="pb-call-step">
      <img src={step.icon} alt="" width="18" height="18" />
      {step.connection}
      <span className="pb-working" aria-hidden="true">
        {locked ? 'Checking access' : step.action}
      </span>
      <span className="pb-result">
        {locked ? 'Read only' : step.result}
        <svg
          viewBox="0 0 18 18"
          width="17"
          height="17"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path
            pathLength="1"
            d={locked ? 'M4 8h10v8H4zM6 8V5a3 3 0 0 1 6 0v3' : 'm2.8 9 4.1 4.1 8.3-8.3'}
          />
        </svg>
      </span>
    </li>
  )
}

// Read-only clients never discover the unshared write tools. There is
// no schema lookup or upstream call to show for a missing tool.
function Inspector({ example, client }: { example: Example; client: (typeof clients)[number] }) {
  const { steps } = example
  const [index, setIndex] = useState(0)
  const step = steps[index]
  if (!step) {
    return null
  }

  const locked = client.readOnly && step.write
  return (
    <div className="pb-inspector">
      <fieldset aria-label="Inspect a step">
        {steps.map(({ connection, icon, action, tool, write }, position) => {
          return (
            <button
              type="button"
              key={action}
              aria-pressed={position === index}
              aria-label={`${position + 1}. ${connection}, ${action}`}
              onClick={() => {
                track('demo_step', {
                  task: example.name,
                  client: client.name,
                  step: position + 1,
                  connection,
                  tool,
                  locked: client.readOnly && Boolean(write),
                })
                setIndex(position)
              }}
            >
              <img src={icon} alt="" width="18" height="18" />
            </button>
          )
        })}
      </fieldset>
      <div aria-live="polite" aria-atomic="true">
        <dl key={index}>
          <div>
            <dt>patchbay.search</dt>
            <dd>{step.connection}</dd>
            {locked && <dd>Read only</dd>}
          </div>
          {!locked && (
            <>
              <div>
                <dt>patchbay.describe</dt>
                <dd>{step.tool}</dd>
              </div>
              <div>
                <dt>patchbay.call</dt>
                <dd>{step.input}</dd>
              </div>
            </>
          )}
        </dl>
        <p>
          {locked
            ? `Claude can only read from ${step.connection}. No write tool was available for this step.`
            : step.detail}
        </p>
      </div>
    </div>
  )
}

function Transcript({
  example,
  client,
  disabled,
}: {
  example: Example
  client: (typeof clients)[number]
  disabled: boolean
}) {
  const [inspecting, setInspecting] = useState(false)
  const answer = client.readOnly ? example.readOnlyAnswer : example.answer
  return (
    <>
      <blockquote className="pb-message" aria-label="You">
        <p className="pb-prompt">{example.request}</p>
      </blockquote>
      <div className="pb-route">
        <PatchbayMark />
        <span className="pb-route-label">
          <span>Patchbay</span>
          <code aria-hidden="true">patchbay.search</code>
          <code aria-hidden="true">patchbay.describe</code>
          <code aria-hidden="true">patchbay.call</code>
        </span>
        <button
          type="button"
          disabled={disabled}
          aria-expanded={inspecting}
          onClick={() => {
            track('demo_view', {
              task: example.name,
              client: client.name,
              view: inspecting ? 'results' : 'tool_calls',
            })
            setInspecting(!inspecting)
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 18 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path
              d={inspecting ? 'M8 3 2 9l6 6M2 9h14' : 'm5 5-4 4 4 4m8-8 4 4-4 4M10.5 3l-3 12'}
            />
          </svg>
          {inspecting ? 'Results' : 'Tool calls'}
        </button>
      </div>
      <div className="pb-activity">
        <ul aria-label="Example tool results" aria-hidden={inspecting}>
          {example.steps.map((step) => {
            return (
              <Outcome
                key={step.action}
                step={step}
                locked={client.readOnly && Boolean(step.write)}
              />
            )
          })}
        </ul>
        {inspecting && <Inspector example={example} client={client} />}
      </div>
      <div className="pb-response" role="status" aria-atomic="true">
        <img src={client.icon} width="22" height="22" alt={client.name} />
        <p className="pb-reply">
          {Array.from(answer.matchAll(/\S+\s*/g), (word, index) => {
            return (
              <span key={word.index} style={{ animationDelay: `${3750 + index * 56}ms` }}>
                {word[0]}
              </span>
            )
          })}
        </p>
      </div>
    </>
  )
}

export function Session({
  example,
  run,
  replay,
  disabled,
}: {
  example: Example
  run: number
  replay: () => void
  disabled: boolean
}) {
  const [selected, select] = useState(0)
  const client = clients[selected] ?? clients[0]

  return (
    <>
      <div className="pb-session">
        <ClientPicker
          choices={clients}
          disabled={disabled}
          selected={selected}
          choose={(index) => {
            const choice = clients[index]
            if (choice) {
              track('demo_agent', {
                task: example.name,
                client: choice.name,
                readOnly: choice.readOnly,
              })
            }

            select(index)
            replay()
          }}
        />
        {client.readOnly && <span>Read only</span>}
        <button
          className="pb-replay"
          type="button"
          disabled={disabled}
          onClick={() => {
            track('demo_replay', { task: example.name, client: client.name })
            replay()
          }}
          aria-label="Replay example"
        >
          <ReplayIcon />
          Replay
        </button>
      </div>
      <Transcript key={run} example={example} client={client} disabled={disabled} />
    </>
  )
}
