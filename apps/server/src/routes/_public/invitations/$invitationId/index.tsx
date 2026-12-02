import { workspaceInvitationIdSchema, workspaceRoleLabels } from '@patchbay/contracts'
import { useMutation } from '@tanstack/react-query'
import { ClientOnly, createFileRoute } from '@tanstack/react-router'
import { ProviderLogo } from '../../../../components/provider-logo'
import { Button } from '../../../../components/ui/button'
import { Card, CardContent } from '../../../../components/ui/card'
import { FieldError } from '../../../../components/ui/field'
import { RequestResultError } from '../../../../lib/request-result'
import { mutationOptions } from '../../../../mutations'
import { queryOptions } from '../../../../queries'

export const Route = createFileRoute('/_public/invitations/$invitationId/')({
  validateSearch: (search): { github?: 'failed' } => {
    return search.github === 'failed' ? { github: 'failed' } : {}
  },
  beforeLoad: async ({ context, params }) => {
    const parsed = workspaceInvitationIdSchema.safeParse(params)
    const invitation = parsed.success
      ? await context.queryClient.fetchQuery(
          queryOptions.invitations.inspect(parsed.data.invitationId),
        )
      : null

    return { invitation }
  },
  errorComponent: () => {
    return <p role="alert">The invitation could not be loaded. Reload to try again.</p>
  },
  component: Invitation,
})

function Invitation() {
  const { invitation } = Route.useRouteContext()
  const { invitationId } = Route.useParams()
  const { github } = Route.useSearch()
  const failed = github === 'failed'
  const invitationSignInMutation = useMutation(mutationOptions.invitations.signIn())
  const acceptInvitationMutation = useMutation(mutationOptions.invitations.accept())
  const acceptError = acceptInvitationMutation.error
  const acceptErrorCode = acceptError instanceof RequestResultError ? acceptError.code : undefined

  if (!invitation || acceptErrorCode === 'INVITATION_UNAVAILABLE') {
    return (
      <main>
        <h1 className="text-3xl font-semibold">Invitation unavailable</h1>
        <p className="mt-3 text-muted-foreground">
          Ask the person who shared this link for a new invitation.
        </p>
      </main>
    )
  }

  // A failed callback may leave an older signed-in session in this browser.
  const recipient =
    failed || acceptErrorCode === 'INVITATION_CONSENT_REQUIRED' ? null : invitation.recipient
  const accountInvitation = invitation.kind === 'account'
  const error =
    invitationSignInMutation.error?.message ??
    acceptError?.message ??
    (failed
      ? invitation.emailRestricted
        ? 'GitHub could not verify the recipient email. Try again with the GitHub account that has this invitation’s email verified.'
        : 'GitHub sign-in could not be completed. Use a GitHub account with a verified email and try again.'
      : undefined)

  return (
    <main className="mx-auto max-w-md">
      <h1 className="text-3xl font-semibold">
        {recipient
          ? `Join ${recipient.workspaceName}`
          : accountInvitation
            ? 'Join Patchbay'
            : 'Shared Workspace invitation'}
      </h1>
      <Card className="mt-6">
        <CardContent className="space-y-4">
          {recipient && (
            <dl className="space-y-2">
              <div>
                <dt className="text-sm text-muted-foreground">Role</dt>
                <dd>{workspaceRoleLabels[recipient.role]}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">GitHub account</dt>
                <dd>@{recipient.githubLogin}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Verified email</dt>
                <dd>{recipient.email}</dd>
              </div>
            </dl>
          )}
          {error && <FieldError>{error}</FieldError>}
          {!recipient && (
            <p className="text-sm text-muted-foreground">
              {accountInvitation
                ? 'Continue with GitHub to create your Patchbay account.'
                : 'If you’re new to Patchbay, continuing creates your account and joins this Shared Workspace.'}
              {invitation.emailRestricted &&
                ' Use the GitHub account with the invited email address.'}
            </p>
          )}
          <ClientOnly fallback={<p role="status">Loading invitation actions…</p>}>
            {recipient ? (
              <Button
                type="button"
                disabled={acceptInvitationMutation.isPending}
                onClick={() => {
                  acceptInvitationMutation.mutate(
                    { invitationId, consentId: recipient.consentId },
                    {
                      onSuccess: ({ workspaceId }) => {
                        return window.location.assign(`/workspaces/${workspaceId}`)
                      },
                    },
                  )
                }}
              >
                {acceptInvitationMutation.isPending ? 'Accepting…' : 'Accept invitation'}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={invitationSignInMutation.isPending}
                onClick={() => {
                  invitationSignInMutation.mutate(
                    { invitationId },
                    {
                      onSuccess: ({ url }) => window.location.assign(url),
                    },
                  )
                }}
              >
                <ProviderLogo
                  providerId="github"
                  className="size-4 rounded-none border-0 bg-transparent [&_img]:size-4 [&_img]:invert dark:[&_img]:invert-0"
                />
                {invitationSignInMutation.isPending ? 'Opening GitHub…' : 'Continue with GitHub'}
              </Button>
            )}
          </ClientOnly>
        </CardContent>
      </Card>
    </main>
  )
}
