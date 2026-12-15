import { createFileRoute, notFound } from '@tanstack/react-router'

// Keep the studio experiments and their WebGL dependencies out of the public bundle.
const preview = import.meta.env.DEV
  ? await import('../../components/prototype/scroll-craft/scroll-landing')
  : undefined

export const Route = createFileRoute('/prototype/scroll')({
  validateSearch: (
    search,
  ): {
    intro?: 'hardware' | 'draw'
    variant?: 'story' | 'hardware' | 'live' | 'studio'
    light?: 'warm'
    glass?: 'reeded' | 'satin'
  } => {
    if (search.intro === 'hardware' || search.intro === 'draw') {
      return { intro: search.intro }
    }

    if (search.variant === 'studio') {
      return {
        variant: 'studio',
        ...(search.light === 'warm' ? { light: 'warm' } : {}),
        ...(search.glass === 'reeded' || search.glass === 'satin' ? { glass: search.glass } : {}),
      }
    }

    return search.variant === 'story' || search.variant === 'hardware' || search.variant === 'live'
      ? { variant: search.variant }
      : {}
  },
  beforeLoad: () => {
    if (!import.meta.env.DEV) {
      throw notFound()
    }
  },
  head: () => preview?.scrollLandingHead ?? {},
  component: ScrollPreview,
})

function ScrollPreview() {
  const { intro, variant, light = 'blue', glass = 'satin' } = Route.useSearch()
  if (!preview) {
    throw notFound()
  }

  return (
    <preview.ScrollLanding
      key={`${intro ?? variant ?? 'scroll'}-${light}-${glass}`}
      intro={intro}
      variant={variant}
      panelLight={light}
      panelGlass={glass}
    />
  )
}
