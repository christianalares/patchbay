import { createFileRoute, Link } from '@tanstack/react-router'
import { docsHead, guides } from '../../components/docs/guides'

export const Route = createFileRoute('/docs/')({
  head: () => docsHead('Documentation', 'Install and run Patchbay on your own infrastructure.'),
  component: Documentation,
})

function Documentation() {
  return (
    <article>
      <h1>Self-host Patchbay</h1>
      <p className="docs-lead">
        Choose where to run Patchbay. A guided installer sets up Docker and walks you through GitHub
        sign-in.
      </p>
      <div className="docs-choices">
        <Link to={guides.home.path}>
          <strong>{guides.home.label}</strong>
          <span>{guides.home.description}</span>
        </Link>
        <Link to={guides.vps.path}>
          <strong>{guides.vps.label}</strong>
          <span>{guides.vps.description}</span>
        </Link>
      </div>
      <p>
        Already running Patchbay?{' '}
        <Link to={guides.docker.path} hash="upgrade-patchbay">
          Upgrade your installation
        </Link>{' '}
        or check the <Link to={guides.docker.path}>Docker reference</Link>.
      </p>
    </article>
  )
}
