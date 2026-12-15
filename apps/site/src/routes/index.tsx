import { createFileRoute } from '@tanstack/react-router'
import { Home, homeHead } from '../components/home/home'

export const Route = createFileRoute('/')({
  head: () => homeHead,
  component: Home,
})
