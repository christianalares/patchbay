import { OpenPanel } from '@openpanel/web'

// This module runs once per document, even if React remounts the homepage.
export const panel = new OpenPanel({ clientId: import.meta.env.OPENPANEL_CLIENT_ID.trim() })

// Section links belong to the same page. Keep campaign attribution without
// forwarding arbitrary query parameters, fragments or private referrer paths.
const page = new URL(location.origin)
const params = new URLSearchParams(location.search)
for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
  const value = params.get(key)
  if (value) {
    page.searchParams.set(key, value)
  }
}

if (document.referrer) {
  panel.setGlobalProperties({ __referrer: new URL(document.referrer).origin })
}

panel.screenView(page.href)

const seen = new Set<string>()
let nextDepth = 25

export function observePage(signal: AbortSignal) {
  const sections = new IntersectionObserver(
    (entries, observer) => {
      for (const { target, intersectionRatio } of entries) {
        const section = target.getAttribute('data-section')
        if (section && intersectionRatio >= 0.1) {
          observer.unobserve(target)
          if (!seen.has(section)) {
            seen.add(section)
            void panel.track('section_view', { section })
          }
        }
      }
    },
    { threshold: 0.1 },
  )

  for (const section of document.querySelectorAll('section[data-section], footer[data-section]')) {
    sections.observe(section)
  }

  signal.addEventListener('abort', () => sections.disconnect(), { once: true })

  function measureDepth() {
    const height = document.documentElement.scrollHeight
    const bottom = Math.ceil(window.scrollY + window.innerHeight) + 1
    while (nextDepth <= 100 && bottom >= (height * nextDepth) / 100) {
      void panel.track('scroll_depth', { percent: nextDepth })
      nextDepth += 25
    }

    if (nextDepth > 100) {
      window.removeEventListener('scroll', measureDepth)
    }
  }

  window.addEventListener('scroll', measureDepth, { passive: true, signal })
  measureDepth()
}
