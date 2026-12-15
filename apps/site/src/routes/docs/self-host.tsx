import { createFileRoute } from '@tanstack/react-router'
import { docsHead, guides } from '../../components/docs/guides'
import { InstallGuide } from '../../components/docs/install-guide'

export const Route = createFileRoute('/docs/self-host')({
  head: () => docsHead(guides.docker.title, guides.docker.description),
  component: () => <InstallGuide guide={guides.docker} />,
})
