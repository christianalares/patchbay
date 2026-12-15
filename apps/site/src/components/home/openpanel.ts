import { OpenPanel } from '@openpanel/web'

// This module runs once per document, even if React remounts the homepage.
const panel = new OpenPanel({
  clientId: import.meta.env.VITE_OPENPANEL_CLIENT_ID.trim(),
  trackOutgoingLinks: true,
  trackAttributes: true,
})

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
