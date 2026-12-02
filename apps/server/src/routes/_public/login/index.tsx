import { ownerReturnPath } from '@patchbay/contracts'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { OwnerLoginForm } from '../../../components/forms/owner-login-form'
import { Icon } from '../../../components/icon'
import { CollaborativeLogin } from '../../../components/identity/collaborative-login'
import { Button } from '../../../components/ui/button'
import { Card, CardContent } from '../../../components/ui/card'
import { mutationOptions } from '../../../mutations'
import { queryOptions } from '../../../queries'

export const Route = createFileRoute('/_public/login/')({
  head: () => ({ meta: [{ title: 'Sign in · Patchbay' }] }),
  validateSearch: (
    input: Record<string, unknown>,
  ): {
    returnTo?: ReturnType<typeof ownerReturnPath>
    github?: 'failed' | 'signup-closed'
  } => {
    const github =
      input.github === 'failed' || input.github === 'signup-closed' ? input.github : undefined

    return {
      ...(github ? { github } : {}),
      ...(input.returnTo === undefined ? {} : { returnTo: ownerReturnPath(input.returnTo) }),
    }
  },
  component: Login,
})
function Login() {
  const { data: status } = useSuspenseQuery(queryOptions.installation.status())
  const { github } = Route.useSearch()

  if (status.mode === 'collaborative') {
    return (
      <CollaborativeLogin
        publicSignup={status.publicSignup}
        operatorRecoveryAvailable={status.setup === 'complete' && status.operatorRecoveryAvailable}
        setupRequired={status.setup === 'required'}
        error={github}
      />
    )
  }

  return <OwnerLogin />
}

function OwnerLogin() {
  const navigate = useNavigate()
  const { returnTo } = Route.useSearch()
  const loginOwnerMutation = useMutation(mutationOptions.owner.login())

  return (
    <main className="mx-auto max-w-md">
      <Icon name="shield" className="mb-4 size-7 text-primary" />
      <h1 className="text-3xl font-semibold tracking-tight">Owner sign in</h1>
      <p className="mt-3 text-muted-foreground">Manage this Patchbay installation.</p>
      <Card className="mt-6">
        <CardContent className="space-y-4">
          <OwnerLoginForm
            id="owner-login"
            defaults={{ email: '', password: '' }}
            pending={loginOwnerMutation.isPending}
            error={loginOwnerMutation.error?.message}
            onSubmit={(input) => {
              return loginOwnerMutation.mutate(input, {
                onSuccess: () => {
                  void navigate({ href: returnTo ?? '/connections' })
                },
              })
            }}
          />
          <Button
            type="submit"
            form="owner-login"
            disabled={loginOwnerMutation.isPending}
            className="w-full"
          >
            {loginOwnerMutation.isPending ? 'Signing in…' : 'Sign in'}
          </Button>
          <Link to="/recovery" className="block text-sm underline">
            Recover Owner access
          </Link>
        </CardContent>
      </Card>
    </main>
  )
}
