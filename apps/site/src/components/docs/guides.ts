import dockerMarkdown from '../../../../../docs/operations/docker.md?raw'
import homeMarkdown from '../../../../../docs/operations/docker-home.md?raw'
import vpsMarkdown from '../../../../../docs/operations/docker-vps.md?raw'
import { favicon } from '../brand'

export const guides = {
  docker: {
    title: 'Install Patchbay with Docker',
    label: 'Docker reference',
    path: '/docs/self-host',
    source: 'docs/operations/docker.md',
    description: 'Manual Docker setup, upgrades, troubleshooting and recovery.',
    markdown: dockerMarkdown,
  },
  home: {
    title: 'Home server setup',
    label: 'Home server or NAS',
    path: '/docs/home-server',
    source: 'docs/operations/docker-home.md',
    description: 'Private access with your own HTTPS proxy or Tailscale.',
    markdown: homeMarkdown,
  },
  vps: {
    title: 'VPS setup',
    label: 'VPS or cloud server',
    path: '/docs/vps',
    source: 'docs/operations/docker-vps.md',
    description: 'Use your own domain with automatic HTTPS for remote Clients.',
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
