import { createFileRoute } from '@tanstack/react-router'
import { docsHead, guides } from '../../components/docs/guides'
import { InstallGuide } from '../../components/docs/install-guide'

export const Route = createFileRoute('/docs/home-server')({
  head: () => docsHead(guides.home.title, guides.home.description),
  component: () => <InstallGuide guide={guides.home} />,
})
