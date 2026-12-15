import { createFileRoute } from '@tanstack/react-router'
import { docsHead, guides } from '../../components/docs/guides'
import { InstallGuide } from '../../components/docs/install-guide'

export const Route = createFileRoute('/docs/vps')({
  head: () => docsHead(guides.vps.title, guides.vps.description),
  component: () => <InstallGuide guide={guides.vps} />,
})
