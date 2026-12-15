import { useState } from 'react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import { type Guide, guides } from './guides'

const sourceRef = import.meta.env.DOCS_SOURCE_REF
const repository = `https://github.com/christianalares/patchbay/blob/${sourceRef}/`
const clone = 'git clone https://github.com/christianalares/patchbay.git patchbay &&'

function guideLink(href: string, guide: Guide) {
  if (href.startsWith('#')) {
    return href
  }

  const url = new URL(href, `${repository}${guide.source}`)
  const target = Object.values(guides).find((candidate) => {
    return `${url.origin}${url.pathname}` === `${repository}${candidate.source}`
  })

  return target ? `${target.path}${url.hash}` : defaultUrlTransform(url.href)
}

function headingId(heading: string) {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .replaceAll(' ', '-')
}

export function InstallGuide({ guide }: { guide: Guide }) {
  const [copyStatus, setCopyStatus] = useState('')
  const markdownUrl = `${repository}${guide.source}`
  const body = guide.markdown.slice(guide.markdown.indexOf('\n') + 1)
  const markdown =
    sourceRef === 'main'
      ? body
      : body.replace(clone, `${clone}\n  git -C patchbay checkout --detach ${sourceRef} &&`)
  const prompt = `Help me self-host Patchbay using ${markdownUrl} and its guided installer.

Check my platform, Docker Compose and which MCP Client I plan to use. Check where that Client runs and whether it can reach the server. Use the existing Compose setup and keep access private unless I approve public access. Preserve any existing secrets, settings and volumes.

Show me the exact GitHub callback and let me complete secret entry, setup code generation and sign-in in my own terminal or browser. Verify readiness, then guide me through authorizing a Client and running a read-only tool. Show me how to back up the installation.`

  async function copyPrompt() {
    if (!navigator.clipboard) {
      setCopyStatus('Select the prompt below to copy it.')
      return
    }

    try {
      await navigator.clipboard.writeText(prompt)
      setCopyStatus('Prompt copied.')
    } catch {
      setCopyStatus('Select the prompt below to copy it.')
    }
  }

  return (
    <article className="docs-guide">
      <h1>{guide.title}</h1>
      <Markdown
        skipHtml
        urlTransform={(href) => guideLink(href, guide)}
        components={{
          h2: ({ children }) => {
            return (
              <h2 id={typeof children === 'string' ? headingId(children) : undefined}>
                {children}
              </h2>
            )
          },
        }}
      >
        {markdown}
      </Markdown>
      <div className="docs-guide-actions">
        <details>
          <summary>Set up with an agent</summary>
          <pre className="docs-prompt">{prompt}</pre>
          <button type="button" onClick={copyPrompt}>
            Copy setup prompt
          </button>
          <span className="docs-copy-status" role="status">
            {copyStatus}
          </span>
        </details>
        <a href={markdownUrl}>View Markdown</a>
      </div>
    </article>
  )
}
