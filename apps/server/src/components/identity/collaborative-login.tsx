import { useMutation } from '@tanstack/react-query'
import { Link, useHydrated } from '@tanstack/react-router'
import { mutationOptions } from '../../mutations'
import { Icon } from '../icon'
import { ProviderLogo } from '../provider-logo'
import { Button } from '../ui/button'
import { Card, CardContent } from '../ui/card'
import { FieldError } from '../ui/field'

export function CollaborativeLogin({
  setupRequired,
  signupsEnabled,
  error,
}: {
  setupRequired: boolean
  signupsEnabled: boolean | undefined
  error?: 'failed' | 'signup-closed' | undefined
}) {
  const hydrated = useHydrated()
  const loginMutation = useMutation(mutationOptions.identity.login())
  const errorMessage =
    loginMutation.error?.message ??
    {
      failed: 'GitHub sign-in could not be completed. Check your GitHub account and try again.',
      'signup-closed':
        'Public signup is closed. Use your linked GitHub account or ask for an invitation.',
    }[error ?? 'failed']

  return (
    <main className="mx-auto flex min-h-[65svh] max-w-sm items-center">
      <Card className="w-full rounded-2xl shadow-sm [--card-spacing:--spacing(7)] sm:[--card-spacing:--spacing(8)]">
        <CardContent className="flex flex-col items-center text-center">
          <div className="mb-5 grid size-12 place-items-center rounded-xl border bg-background shadow-xs">
            <Icon name="cable" className="size-6" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {signupsEnabled ? 'Welcome to Patchbay' : 'Sign in to Patchbay'}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {signupsEnabled
              ? 'Sign in or create an account with GitHub.'
              : signupsEnabled === false
                ? 'New accounts are by invitation.'
                : 'Open your Personal Workspace with GitHub.'}
          </p>
          {(error || loginMutation.error) && (
            <FieldError className="mt-4">{errorMessage}</FieldError>
          )}
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="mt-7 h-11 w-full gap-2 rounded-lg text-sm"
            disabled={!hydrated || loginMutation.isPending}
            onClick={() => {
              loginMutation.mutate(undefined, {
                onSuccess: ({ url }) => window.location.assign(url),
              })
            }}
          >
            <ProviderLogo
              providerId="github"
              className="size-5 rounded-none border-0 bg-transparent [&_img]:size-5"
            />
            {loginMutation.isPending
              ? 'Opening GitHub…'
              : signupsEnabled
                ? 'Continue with GitHub'
                : 'Sign in with GitHub'}
          </Button>
          {signupsEnabled === undefined && (
            <Link
              to={setupRequired ? '/setup' : '/recovery'}
              className="mt-5 text-xs text-muted-foreground underline-offset-4 hover:underline"
            >
              {setupRequired ? 'Claim this installation' : 'Recover Installation Operator access'}
            </Link>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
