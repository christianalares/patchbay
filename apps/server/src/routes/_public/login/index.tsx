import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { CollaborativeLogin } from '../../../components/identity/collaborative-login'
import { queryOptions } from '../../../queries'

export const Route = createFileRoute('/_public/login/')({
  head: () => ({ meta: [{ title: 'Sign in · Patchbay' }] }),
  validateSearch: (
    input: Record<string, unknown>,
  ): {
    github?: 'failed' | 'signup-closed'
  } => {
    const github =
      input.github === 'failed' || input.github === 'signup-closed' ? input.github : undefined

    return {
      ...(github ? { github } : {}),
    }
  },
  component: Login,
})
function Login() {
  const { data: status } = useSuspenseQuery(queryOptions.installation.status())
  const { github } = Route.useSearch()

  return (
    <CollaborativeLogin
      publicSignup={status.publicSignup}
      operatorRecoveryAvailable={status.setup === 'complete' && status.operatorRecoveryAvailable}
      setupRequired={status.setup === 'required'}
      error={github}
    />
  )
}
