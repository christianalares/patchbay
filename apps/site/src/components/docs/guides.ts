import dockerMarkdown from '../../../../../docs/operations/docker.md?raw'
import homeMarkdown from '../../../../../docs/operations/docker-home.md?raw'
import vpsMarkdown from '../../../../../docs/operations/docker-vps.md?raw'
import { favicon } from '../brand'

export const guides = {
  docker: {
    title: 'Install Patchbay with Docker',
    label: 'Docker install',
    path: '/docs/self-host',
    source: 'docs/operations/docker.md',
    description: 'Build Patchbay, claim your installation and connect your first MCP Client.',
    markdown: dockerMarkdown,
  },
  home: {
    title: 'Home server setup',
    label: 'Home server or NAS',
    path: '/docs/home-server',
    source: 'docs/operations/docker-home.md',
    description: 'Use Docker Compose with private HTTPS on your home server or NAS.',
    markdown: homeMarkdown,
  },
  vps: {
    title: 'VPS setup',
    label: 'VPS or cloud server',
    path: '/docs/vps',
    source: 'docs/operations/docker-vps.md',
    description: 'Run Patchbay with your own domain and public HTTPS for remote Clients.',
    markdown: vpsMarkdown,
  },
} as const

export type Guide = (typeof guides)[keyof typeof guides]

export function docsHead(title: string, description: string) {
  return {
    meta: [{ title: `${title} · Patchbay` }, { name: 'description', content: description }],
    links: [{ rel: 'icon', href: favicon, type: 'image/svg+xml' }],
  }
}
