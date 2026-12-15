import { useLayoutEffect, useRef, useState } from 'react'
import { PatchbayMark } from '../brand'
import { track } from './analytics'
import { useDemo } from './controls'
import { PaperCorners } from './paper-corner'
import { type PaperTurn, turnPaper } from './paper-turn'
import { Imprint, SkillSync } from './skill-sync'
import './skills.css'
import './paper-turn.css'

const skills = [
  {
    name: 'review-a-change',
    title: 'Review a change',
    description: 'Check a pull request before merging.',
    steps: [
      'Read the linked issue and the diff. State what the change is meant to fix.',
      'Trace one failure case through the changed code. Check whether a test covers it.',
      'Report findings in order of severity. Include a file and line for each one.',
    ],
  },
  {
    name: 'meeting-brief',
    title: 'Meeting brief',
    description: 'Prepare a short brief for the next meeting.',
    steps: [
      'Find the next event on my work calendar. Include its time and attendees.',
      'Look for recent messages about the agenda in the team channel.',
      'List the open decisions and link to the discussion behind each one.',
    ],
  },
  {
    name: 'release-notes',
    title: 'Release notes',
    description: 'Write release notes from merged changes.',
    steps: [
      'Find pull requests merged since the last release. Group them by feature.',
      'Describe what people can do now. Leave out internal refactors.',
      'Put any required upgrade steps first and link each change to its pull request.',
    ],
  },
  {
    name: 'bug-triage',
    title: 'Bug triage',
    description: 'Write a bug report from a support thread.',
    steps: [
      'Note when the bug first appeared, on which device and in which version.',
      'List the steps to reproduce it. Compare the actual result with the expected one.',
      'Check for duplicates before filing an issue. Link to the original thread.',
    ],
  },
]

export function Skills() {
  const { screen, run, replay, ready } = useDemo()
  const [order, setOrder] = useState(skills)
  const stack = useRef<HTMLDivElement>(null)
  const release = useRef<PaperTurn>(undefined)
  const [active, next] = order

  useLayoutEffect(() => {
    const departing = stack.current?.querySelector<HTMLElement>(
      `[data-depth="${order.length - 1}"]`,
    )
    if (
      !departing ||
      order === skills ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }

    return turnPaper(departing, release.current)?.reset
  }, [order])

  function show(skill: (typeof skills)[number], turn?: PaperTurn) {
    if (active && skill !== active) {
      const remaining = order.filter((page) => page !== skill && page !== active)
      release.current = turn
      setOrder([skill, ...remaining, active])
    }

    replay()
  }

  return (
    <section
      className="pb-skills pb-width"
      id="skills"
      data-section="skills"
      aria-labelledby="skills-title"
      data-sc-act="flow"
    >
      <div>
        <div data-sc-copy="">
          <h2 id="skills-title">Take your skills with you.</h2>
          <p>
            Create a skill in Codex and save it in Patchbay with the built&#x2011;in MCP&nbsp;tools.
            Ask your other AI&nbsp;apps to sync it after each edit.
          </p>
        </div>
        <fieldset disabled={!ready} aria-label="Example skills">
          {skills.map((skill) => {
            return (
              <button
                type="button"
                key={skill.name}
                data-track="demo_skill"
                data-skill={skill.name}
                onClick={() => show(skill)}
                aria-pressed={skill === active}
              >
                <svg
                  aria-hidden="true"
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                >
                  <path d="M2 7V5a1 1 0 0 1 1-1h6l2 3h10a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7Z" />
                  <path d="M2 10h20" />
                </svg>
                <span>{skill.title}</span>
              </button>
            )
          })}
        </fieldset>
      </div>
      <div className="pb-library" data-running={run > 0}>
        <div ref={stack} className="pb-pages" aria-live="polite">
          {skills.map((skill) => {
            const selected = skill === active

            return (
              <article
                key={skill.name}
                data-depth={order.indexOf(skill)}
                aria-hidden={!selected}
                inert={!selected}
              >
                <div className="pb-paper">
                  <div className="pb-front">
                    <div className="pb-print">
                      <div className="pb-paper-head">
                        <PatchbayMark />
                        <span>SKILL.md</span>
                      </div>
                      <h3>{skill.title}</h3>
                      <p>{skill.description}</p>
                      <ol>
                        {skill.steps.map((step) => {
                          return <li key={step}>{step}</li>
                        })}
                      </ol>
                      <Imprint key={selected ? run : 0} />
                    </div>
                    <div aria-hidden="true" className="pb-shade" />
                  </div>
                  <div aria-hidden="true" className="pb-fold">
                    <div className="pb-light" />
                  </div>
                </div>
              </article>
            )
          })}
          {next && (
            <PaperCorners
              disabled={!ready}
              onTurn={(turn, gesture) => {
                track('skill_turn', { skill: next.name, corner: turn.corner, gesture })
                show(next, turn)
              }}
            />
          )}
        </div>
        <div ref={screen} className="pb-sync">
          <SkillSync
            run={run}
            ready={ready}
            replay={() => {
              if (active) {
                track('skill_sync_replay', { skill: active.name })
              }

              replay()
            }}
          />
        </div>
      </div>
    </section>
  )
}
