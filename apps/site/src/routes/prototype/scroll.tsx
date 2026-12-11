import { createFileRoute, notFound } from '@tanstack/react-router'
import {
  ScrollLanding,
  scrollLandingHead,
} from '../../components/prototype/scroll-craft/scroll-landing'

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
  head: () => scrollLandingHead,
  component: ScrollPreview,
})

function ScrollPreview() {
  const { intro, variant, light = 'blue', glass = 'satin' } = Route.useSearch()
  return (
    <ScrollLanding
      key={`${intro ?? variant ?? 'scroll'}-${light}-${glass}`}
      intro={intro}
      variant={variant}
      panelLight={light}
      panelGlass={glass}
    />
  )
}
