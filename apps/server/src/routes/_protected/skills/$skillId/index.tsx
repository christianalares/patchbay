import { createFileRoute } from '@tanstack/react-router'
import { SkillsLibrary } from '../../../../components/skills/skills-library'

export const Route = createFileRoute('/_protected/skills/$skillId/')({
  staticData: { workspaceEdgeToEdge: true },
  component: Screen,
})

function Screen() {
  const { personalWorkspace } = Route.useRouteContext()
  const { skillId } = Route.useParams()
  return <SkillsLibrary key={skillId} personalId={personalWorkspace.id} skillId={skillId} />
}
