let analytics: Promise<typeof import('./openpanel') | undefined> | undefined

// Keep interactions made while the SDK is loading. A blocked request should
// never hold up a click, a navigation or an animation.
export function track(name: string, properties: Record<string, string | boolean | number>) {
  void analytics?.then((sdk) => sdk?.panel.track(name, properties)).catch(() => {})
}

// Links and simple buttons declare their action in the markup. Stateful
// controls report their result directly, including keyboard and drag gestures.
function activated(event: MouseEvent) {
  if (!(event.target instanceof Element)) {
    return
  }

  const control = event.target.closest<HTMLElement>('a[data-track], button[data-track]')
  if (!control?.dataset.track || control.matches(':disabled')) {
    return
  }

  const { track: name, destination, task, client, skill } = control.dataset
  if (control instanceof HTMLAnchorElement) {
    if (event.button === 0 || event.button === 1) {
      track(name, {
        placement: control.closest<HTMLElement>('[data-section]')?.dataset.section ?? 'header',
        destination: destination ?? control.hash.slice(1),
        href: control.getAttribute('href') ?? '',
      })
    }

    return
  }

  if (event.type === 'click') {
    track(name, {
      ...(task && { task }),
      ...(client && { client }),
      ...(skill && { skill }),
      ...((task || skill) && { replay: control.getAttribute('aria-pressed') === 'true' }),
    })
  }
}

export function startAnalytics() {
  if (
    !import.meta.env.PROD ||
    !import.meta.env.OPENPANEL_CLIENT_ID.trim() ||
    location.hostname !== 'patchbay.dev' ||
    navigator.doNotTrack === '1' ||
    ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl === true)
  ) {
    return
  }

  const listeners = new AbortController()
  const { signal } = listeners
  analytics ??= import('./openpanel').catch(() => undefined)
  void analytics.then((sdk) => {
    if (!signal.aborted) {
      sdk?.observePage(signal)
    }
  })

  document.addEventListener('click', activated, { capture: true, signal })
  document.addEventListener('auxclick', activated, { capture: true, signal })
  return () => listeners.abort()
}
