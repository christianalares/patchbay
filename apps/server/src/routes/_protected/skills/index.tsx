import { skillStatusSchema } from '@patchbay/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { SkillsLibrary } from '../../../components/skills/skills-library'

export const Route = createFileRoute('/_protected/skills/')({
  staticData: { workspaceEdgeToEdge: true },
  validateSearch: z.object({ status: skillStatusSchema.optional().catch(undefined) }),
  component: Screen,
})

function Screen() {
  const { personalWorkspace } = Route.useRouteContext()
  const { status } = Route.useSearch()
  return <SkillsLibrary personalId={personalWorkspace.id} status={status ?? 'enabled'} />
}
