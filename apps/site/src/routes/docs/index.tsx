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
        Run Patchbay on your own machine with Docker Compose. Choose a guide based on where your
        Clients need to reach it.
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
      <h2>Docker install</h2>
      <p>
        If you already have HTTPS set up, <Link to={guides.docker.path}>start with Docker</Link>.
        The guide covers building from source, GitHub sign-in, and making your first MCP tool call.
      </p>
      <h2>Operate your installation</h2>
      <ul>
        <li>
          <Link to={guides.docker.path} hash="back-up-and-restore">
            Back up and restore
          </Link>
        </li>
        <li>
          <Link to={guides.docker.path} hash="use-the-image-with-external-postgresql">
            Use external PostgreSQL
          </Link>
        </li>
        <li>
          <Link to={guides.docker.path} hash="troubleshoot-setup">
            Troubleshoot setup
          </Link>
        </li>
      </ul>
    </article>
  )
}
