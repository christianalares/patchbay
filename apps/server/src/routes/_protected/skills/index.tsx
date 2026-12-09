import { createFileRoute } from '@tanstack/react-router'
import { SkillsLibrary } from '../../../components/skills/skills-library'

export const Route = createFileRoute('/_protected/skills/')({
  staticData: { workspaceEdgeToEdge: true },
  component: Screen,
})

function Screen() {
  const { personalWorkspace } = Route.useRouteContext()
  return <SkillsLibrary personalId={personalWorkspace.id} />
}
