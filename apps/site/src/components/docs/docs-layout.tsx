import { Link, Outlet } from '@tanstack/react-router'
import { PatchbayMark } from '../brand'
import { guides } from './guides'
import './docs.css'

export function DocsLayout() {
  return (
    <div className="docs-shell">
      <a className="docs-skip" href="#docs-content">
        Skip to content
      </a>
      <header className="docs-header">
        <div>
          <Link className="docs-brand" to="/" aria-label="Patchbay home">
            <PatchbayMark />
            Patchbay
          </Link>
          <Link className="docs-header-link" to="/docs">
            Docs
          </Link>
          <a className="docs-app-link" href="https://app.patchbay.dev/login">
            Open Patchbay
          </a>
        </div>
      </header>
      <div className="docs-layout">
        <nav className="docs-nav" aria-label="Documentation">
          <Link to="/docs" activeOptions={{ exact: true }}>
            Overview
          </Link>
          <Link to={guides.home.path}>{guides.home.label}</Link>
          <Link to={guides.vps.path}>{guides.vps.label}</Link>
          <Link to={guides.docker.path}>{guides.docker.label}</Link>
        </nav>
        <main className="docs-content" id="docs-content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
