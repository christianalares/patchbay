import { useEffect } from 'react'
import { favicon, PatchbayMark } from '../brand'
import { Access } from './access'
import font from './assets/geist-latin.woff2?url'
import { chapters, OpenPatchbay, SourceLink, Wordmark } from './controls'
import { Instrument } from './instrument'
import { Question } from './question'
import { Skills } from './skills'
import './home.css'

export const homeHead = {
  meta: [
    { title: 'Patchbay · One MCP server for your AI agents' },
    { name: 'theme-color', content: '#101011' },
    {
      name: 'description',
      content:
        'Connect apps and MCP servers to Patchbay, choose the tools each AI agent can use, and sync skills across clients.',
    },
  ],
  links: [
    { rel: 'icon', href: favicon, type: 'image/svg+xml' },
    {
      rel: 'preload',
      as: 'font',
      href: font,
      type: 'font/woff2',
      crossOrigin: 'anonymous' as const,
    },
  ],
}

function Chapters({ label }: { label: string }) {
  return (
    <nav aria-label={label}>
      {chapters.map(({ href, title }) => {
        return (
          <a key={href} href={href}>
            {title}
          </a>
        )
      })}
    </nav>
  )
}

function Navigation() {
  return (
    <header className="pb-header pb-width">
      <Wordmark />
      <Chapters label="On this page" />
      <div className="pb-header-actions">
        <SourceLink />
        <OpenPatchbay />
      </div>
    </header>
  )
}

const questions = [
  {
    question: 'What is MCP?',
    answer:
      'The Model Context Protocol is a way for AI apps to find and use tools. Patchbay speaks MCP to your agents and connects to the services behind those tools. You give each agent one Patchbay URL.',
  },
  {
    question: 'Which apps can I connect?',
    answer:
      'Patchbay has setups for GitHub, Slack, Notion, Gmail, Google\u00a0Calendar, Supabase, Neon, Railway, Cloudflare, Vercel and Trigger.dev. You can also add a remote MCP server by URL.',
  },
  {
    question: 'How do I connect my first agent?',
    answer:
      'Sign in with GitHub and add a Connection. Copy the MCP\u00a0URL from Clients into an app that supports remote MCP over HTTP and OAuth. A new client starts with no tools. Choose what to share when you approve it in your\u00a0browser.',
  },
  {
    question: 'Can I connect two accounts from the same app?',
    answer:
      'Yes. Add each account as a separate Connection and give it a name, like GitHub\u00a0Work or GitHub\u00a0Personal. Each has its own credentials and tool permissions.',
  },
  {
    question: 'Can I share tools with my team?',
    answer:
      'As a Workspace Owner or Admin, invite people to a Shared Workspace and choose the tools each member can use. Members can only grant their own clients access within those limits. Removing a member also removes their clients’ access to that\u00a0Workspace.',
  },
  {
    question: 'What happens when I revoke access?',
    answer:
      'Patchbay checks access again on every tool call. Remove a tool to stop future calls, or revoke a client to disconnect it entirely. Your other clients keep their own permissions.',
  },
  {
    question: 'Can I run Patchbay myself?',
    answer: (
      <>
        Yes. You can run the dashboard and MCP endpoint on your own infrastructure with PostgreSQL.
        The{' '}
        <a href="https://github.com/christianalares/patchbay/blob/main/docs/operations/docker.md">
          Docker guide
        </a>{' '}
        covers installation, setup and recovery.
      </>
    ),
  },
]

function Questions() {
  return (
    <section
      className="pb-faq pb-width"
      id="faq"
      aria-labelledby="questions-title"
      data-sc-act="flow"
    >
      <h2 id="questions-title">Questions</h2>
      <div>
        {questions.map(({ question, answer }) => {
          return <Question key={question} question={question} answer={answer} />
        })}
      </div>
    </section>
  )
}

export function Home() {
  useEffect(() => {
    if (
      !import.meta.env.PROD ||
      !import.meta.env.VITE_OPENPANEL_CLIENT_ID?.trim() ||
      location.hostname !== 'patchbay.dev' ||
      navigator.doNotTrack === '1' ||
      ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl === true)
    ) {
      return
    }

    void import('./openpanel').catch(() => {
      // Blocking analytics must not interrupt the demo or navigation.
    })
  }, [])

  return (
    <div className="pb-home" id="top">
      <a className="pb-skip" href="#main">
        Skip to content
      </a>
      <Navigation />
      <main id="main" tabIndex={-1}>
        <Instrument />
        <Access />
        <Skills />
        <Questions />
        <section className="pb-finale" aria-labelledby="close-title" data-sc-act="flow">
          <div className="pb-width">
            <PatchbayMark />
            <h2 id="close-title">Ready to patch in?</h2>
            <OpenPatchbay />
          </div>
        </section>
      </main>
      <footer className="pb-footer pb-width">
        <Wordmark />
        <Chapters label="Footer" />
        <SourceLink />
      </footer>
    </div>
  )
}
