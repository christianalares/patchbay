import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({
  component: Site,
})

function Site() {
  return <h1>Patchbay</h1>
}
