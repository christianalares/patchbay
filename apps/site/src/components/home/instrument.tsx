import { useState } from 'react'
import { Arrow, OpenPatchbay, useDemo } from './controls'
import { examples } from './examples'
import { Receiver } from './receiver'
import { Session } from './session'
import './instrument.css'

export function Instrument() {
  const [channel, select] = useState(0)
  const { screen, run, replay, ready } = useDemo()
  const example = examples[channel] ?? examples[0]

  return (
    <div className="pb-studio pb-width">
      <section
        className="pb-intro"
        aria-labelledby="headline"
        data-section="hero"
        data-sc-act="flow"
      >
        <div data-sc-copy="">
          <h1 id="headline">
            All your tools.
            <br />
            One MCP server.
          </h1>
          <p>
            Connect your apps once. Choose which tools each AI&nbsp;agent&nbsp;can&nbsp;use. Sync
            skills across clients.
          </p>
          <div className="pb-actions">
            <OpenPatchbay />
            <a
              href="/docs"
              className="pb-try"
              data-track="section_link"
              data-destination="self_host"
            >
              Self-host
            </a>
            <a href="#routing" className="pb-try" data-track="try_demo">
              Try the demo <Arrow />
            </a>
          </div>
        </div>
        <Receiver channel={channel} pulse={run} />
      </section>
      <section
        className="pb-demo"
        id="routing"
        data-section="routing"
        aria-labelledby="routing-title"
        data-sc-act="flow"
      >
        <div className="pb-demo-copy" data-sc-copy="">
          <h2 id="routing-title">
            One chat. <br />
            Many apps.
          </h2>
          <p>
            Give your agent one Patchbay&nbsp;URL. Add as many Connections as you need, from
            Team&nbsp;Slack to GitHub&nbsp;Work. Each time you share a new tool, your agent can find
            it on its next search.
          </p>
          <p className="pb-instruction">
            Pick a task and open Tool calls to follow the request. In this demo, Codex can make
            changes and Claude has read-only access.
          </p>
        </div>
        <div className="pb-console" id="demo">
          <fieldset disabled={!ready} aria-label="Example tasks">
            {examples.map(({ name, symbol }, index) => {
              return (
                <button
                  type="button"
                  key={name}
                  data-track="demo_task"
                  data-task={name}
                  onClick={() => {
                    select(index)
                    replay()
                  }}
                  aria-pressed={channel === index}
                >
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d={symbol} />
                  </svg>
                  {name}
                </button>
              )
            })}
          </fieldset>
          <div className="pb-display" ref={screen} data-running={run > 0}>
            <Session example={example} run={run} replay={replay} disabled={!ready} />
          </div>
        </div>
      </section>
    </div>
  )
}
