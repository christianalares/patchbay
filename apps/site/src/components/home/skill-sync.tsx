import { PatchbayMark } from '../brand'
import claudeCode from './assets/agents/claude-code.svg'
import codex from './assets/agents/codex.svg'
import cursor from './assets/agents/cursor.svg'
import gemini from './assets/agents/gemini.svg'
import { ReplayIcon } from './controls'
import './skill-sync.css'

export function Imprint() {
  return (
    <div className="pb-imprint">
      <div className="pb-author">
        <img src={codex} width="26" height="26" alt="" />
        <span>
          Created in <strong>Codex</strong>
        </span>
      </div>
      <div className="pb-stamp">
        <PatchbayMark />
        <span>
          Saved in <strong>Patchbay</strong>
        </span>
      </div>
    </div>
  )
}

const destinations = [
  { icon: claudeCode, name: 'Claude Code' },
  { icon: cursor, name: 'Cursor' },
  { icon: gemini, name: 'Gemini CLI' },
]

type SyncProps = {
  run: number
  ready: boolean
  replay: () => void
}

export function SkillSync({ run, ready, replay }: SyncProps) {
  return (
    <>
      <ul key={run} aria-label="Example apps syncing this skill">
        {destinations.map(({ name, icon }) => {
          return (
            <li key={name}>
              <div className="pb-slot" aria-hidden="true">
                <span className="pb-slip">
                  <PatchbayMark />
                </span>
              </div>
              <div className="pb-app">
                <img src={icon} width="28" height="28" alt="" />
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="m3.5 8 3 3 6-6" fill="none" stroke="currentColor" strokeWidth="2" />
                </svg>
              </div>
              {name}
            </li>
          )
        })}
      </ul>
      <button type="button" disabled={!ready} onClick={replay}>
        <ReplayIcon />
        Replay sync
      </button>
    </>
  )
}
