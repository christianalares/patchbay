import { createFileRoute } from '@tanstack/react-router'
import {
  ScrollLanding,
  scrollLandingHead,
} from '../components/prototype/scroll-craft/scroll-landing'

export const Route = createFileRoute('/')({
  head: () => scrollLandingHead,
  component: Site,
})

function Site() {
  return <ScrollLanding intro={undefined} variant="studio" panelLight="blue" panelGlass="satin" />
}
