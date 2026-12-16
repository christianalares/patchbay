import type { ReactNode } from 'react'
import { favicon, PatchbayMark } from '../brand'
import '../home/home.css'
import './google-policy.css'

export function googlePolicyHead(title: string, path: string) {
  return {
    meta: [{ title: `${title} · Patchbay` }, { name: 'theme-color', content: '#101011' }],
    links: [
      { rel: 'canonical', href: `https://patchbay.dev${path}` },
      { rel: 'icon', href: favicon, type: 'image/svg+xml' },
    ],
  }
}

export function GooglePolicy({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="pb-home pb-policy">
      <header className="pb-header pb-width">
        <a className="pb-wordmark" href="/" aria-label="Patchbay home">
          <PatchbayMark />
          Patchbay
        </a>
        <nav aria-label="Google connection policies">
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
        </nav>
      </header>
      <main className="pb-width pb-policy-content">
        <h1>{title}</h1>
        {children}
      </main>
    </div>
  )
}

export function GooglePolicyContact() {
  return <a href="mailto:christian@hiddenvillage.se">christian@hiddenvillage.se</a>
}
