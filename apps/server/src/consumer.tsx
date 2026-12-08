import {
  type clientConsentSubmissionSchema,
  consumerActionResultSchema,
  consumerClientLogoSchema,
  type consumerEnrollmentInputSchema,
  consumerInteractionPath,
  consumerInteractionSchema,
  failureSchema,
  githubAuthorizationSchema,
  raycastIosCallback,
} from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { cn } from 'cn'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ClientConsentForm } from './components/forms/client-consent-form'
import { ConsumerEnrollmentForm } from './components/forms/consumer-enrollment-form'
import { Icon } from './components/icon'
import { PatchbayLogo } from './components/patchbay-logo'
import { ThemeProvider } from './components/theme-provider'
import { Avatar, AvatarFallback, AvatarImage } from './components/ui/avatar'
import { Button } from './components/ui/button'
import { Card } from './components/ui/card'
import './styles.css'

const data = document.getElementById('consumer-data')
const root = document.getElementById('consumer-root')
if (!data?.textContent || !root) {
  throw new Error('Authorization page is unavailable')
}
const interaction = consumerInteractionSchema.parse(JSON.parse(data.textContent))
const defaults: typeof consumerEnrollmentInputSchema._input = { password: '' }
const consentDefaults: typeof clientConsentSubmissionSchema._input = { toolChoices: {} }
type InteractionPayload =
  | typeof consumerEnrollmentInputSchema._input
  | typeof clientConsentSubmissionSchema._input

function requestInteraction(action: string, payload?: InteractionPayload, signal?: AbortSignal) {
  return fetch(`${consumerInteractionPath(interaction.uid)}/${action}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Patchbay-Request': '1',
    },
    body: JSON.stringify({
      nonce: interaction.nonce,
      ...payload,
    }),
    signal: signal ?? null,
  })
}

function ConsumerPage() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<Error>()
  const [icon, setIcon] = useState<string | null>(null)

  useEffect(() => {
    if (interaction.stage === 'restart') {
      return
    }

    const request = new AbortController()
    void tryCatch(async () => {
      const response = await requestInteraction('logo', undefined, request.signal)
      if (response.ok) {
        const { icon } = consumerClientLogoSchema.parse(await response.json())
        setIcon(icon)
      }
    })

    return () => request.abort()
  }, [])

  async function act(action: string, payload?: InteractionPayload) {
    setPending(true)
    setError(undefined)
    const [failure, location] = await tryCatch(async () => {
      const response = await requestInteraction(action, payload)

      if (stage === 'personal-consent' && action === 'approve' && response.status === 413) {
        throw new OperationError(
          'CLIENT_CONSENT_SELECTION_TOO_LARGE',
          'The selection is too large. Select fewer tools and try again.',
        )
      }

      const rawResult: unknown = await response.json()

      if (action === 'sign-in' && response.ok) {
        return githubAuthorizationSchema.parse(rawResult).url
      }

      const result = consumerActionResultSchema.safeParse(rawResult)

      if (!response.ok || !result.success) {
        const failure = failureSchema.safeParse(rawResult)

        if (failure.success) {
          const { code, message } = failure.data.error
          throw new OperationError(code, message)
        }

        throw new Error('Authorization could not be completed. Try again.')
      }

      const location = new URL(result.data.location, window.location.origin)

      if (location.origin !== window.location.origin) {
        throw new Error('Start authorization again from this installation.')
      }

      return location.href
    })

    if (failure) {
      setError(failure)
      setPending(false)

      return
    }

    window.location.assign(location)
  }

  const { stage, clientName } = interaction
  const consent = stage === 'personal-consent' || stage === 'consent'
  const selectionError =
    isOperationError(error) &&
    ['CLIENT_CONSENT_TOOLS_CHANGED', 'CLIENT_CONSENT_SELECTION_TOO_LARGE'].includes(error.code)
      ? error.message
      : undefined
  const heading =
    stage === 'enroll'
      ? 'Enter your Enrollment Password'
      : stage === 'sign-in'
        ? 'Sign in to authorize this client'
        : stage === 'restart'
          ? 'Restart client authorization'
          : `Authorize ${clientName}`
  const message =
    error?.message ??
    (stage === 'sign-in' && interaction.signInError
      ? 'GitHub sign-in could not be completed.'
      : undefined)

  return (
    <main
      className={cn(
        'grid min-h-dvh place-items-center px-4 py-8',
        stage === 'personal-consent' && 'py-4 sm:py-6',
      )}
    >
      <Card
        className={cn(
          'w-full max-w-[510px] gap-5 rounded-3xl border p-5 shadow-sm ring-0 sm:p-8',
          stage === 'personal-consent' &&
            'gap-4 sm:max-w-[560px] sm:[@media(min-height:640px)]:max-h-[calc(100dvh-3rem)]',
        )}
      >
        <header className="space-y-1 text-center">
          <div className="mb-4 flex items-center justify-center gap-3.5" aria-hidden="true">
            <Avatar className="size-[68px] rounded-2xl bg-muted after:rounded-2xl">
              {icon && (
                <AvatarImage src={icon} alt="" className="rounded-none object-contain p-4" />
              )}
              <AvatarFallback className="rounded-2xl text-lg font-semibold">
                {clientName.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <Icon name="arrowLeftRight" className="size-8 text-muted-foreground" />
            <span className="grid size-[68px] place-items-center rounded-2xl border border-brand/25 bg-brand/10">
              <PatchbayLogo className="size-9" />
            </span>
          </div>
          <span className="sr-only">Patchbay client authorization</span>
          <h1 className="wrap-anywhere text-2xl leading-tight font-semibold tracking-tight sm:text-[27px]">
            {heading}
          </h1>
          {stage === 'personal-consent' && (
            <p className="wrap-anywhere text-[13px] text-muted-foreground">
              Signed in as{' '}
              <strong className="font-medium text-foreground">{interaction.githubLogin}</strong>
            </p>
          )}
          {!consent && <p className="wrap-anywhere text-muted-foreground">{clientName}</p>}
          <p className="wrap-anywhere font-mono text-xs text-muted-foreground">
            {interaction.resource}
          </p>
        </header>
        <div className="flex min-h-0 flex-col gap-2.5 border-t pt-4 text-muted-foreground">
          {stage === 'personal-consent' ? (
            <>
              <ClientConsentForm
                formId="client-consent"
                connections={interaction.connections}
                defaults={consentDefaults}
                error={selectionError ? undefined : error?.message}
                selectionError={selectionError}
                pending={pending}
                onSubmit={(selection) => {
                  void act('approve', selection)
                }}
              />
              {!interaction.refresh && <p>Access credentials expire within five minutes.</p>}
            </>
          ) : stage === 'consent' ? (
            <>
              <h2 className="wrap-anywhere text-base font-semibold text-foreground">
                {interaction.groupName}
              </h2>
              <p>
                This client can use this Access Group&apos;s current permissions. The Owner can add
                or remove Connections and tools later, including newly available tools allowed by
                the group&apos;s modes, without asking you again.
              </p>
              <section aria-label="Current permissions">
                <h3 className="font-medium text-foreground">Current permissions</h3>
                {interaction.connections.length ? (
                  <ul className="mt-1.5 space-y-1.5">
                    {interaction.connections.map((item) => {
                      return (
                        <li key={item.id} className="wrap-anywhere">
                          {item.name} ·{' '}
                          {item.mode === 'all'
                            ? 'All tools, including future tools'
                            : item.mode === 'selected'
                              ? 'Selected tools, requiring current Owner selection'
                              : 'Read-only, requiring current Owner classification'}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p>No Connections are currently granted.</p>
                )}
              </section>
              <p>
                {interaction.refresh
                  ? 'You are approving continuing access. This client may refresh credentials for up to 365 days, with a 30-day inactivity limit. The Owner can revoke access sooner.'
                  : 'Access credentials expire within five minutes. This client does not request continuing access.'}
              </p>
            </>
          ) : stage === 'sign-in' ? (
            <p>Use your Patchbay GitHub sign-in to review this authorization.</p>
          ) : stage === 'restart' ? (
            <p>
              Your GitHub session changed or ended. Start authorization again from your MCP client.
            </p>
          ) : (
            <ConsumerEnrollmentForm
              formId="consumer-enrollment"
              defaults={defaults}
              pending={pending}
              error={error?.message}
              onSubmit={(password) => {
                void act('enroll', { password })
              }}
            />
          )}
        </div>
        <CallbackDetails />
        {stage !== 'enroll' && stage !== 'personal-consent' && message && (
          <p role="alert" className="text-destructive">
            {message}
          </p>
        )}
        <footer className="grid gap-2 min-[380px]:grid-cols-2">
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              void act('cancel')
            }}
          >
            Cancel authorization
          </Button>
          {stage === 'enroll' && (
            <Button type="submit" form="consumer-enrollment" disabled={pending}>
              {pending ? 'Checking…' : 'Continue'}
            </Button>
          )}
          {stage === 'personal-consent' && (
            <Button type="submit" form="client-consent" disabled={pending}>
              {pending ? 'Authorizing…' : 'Authorize client'}
            </Button>
          )}
          {(stage === 'consent' || stage === 'sign-in') && (
            <Button
              disabled={pending}
              onClick={() => {
                void act(consent ? 'approve' : 'sign-in')
              }}
            >
              {consent ? 'Authorize client' : 'Sign in with GitHub'}
            </Button>
          )}
          {stage === 'consent' && (
            <Button
              variant="ghost"
              className="min-[380px]:col-span-2"
              disabled={pending}
              onClick={() => {
                void act('forget')
              }}
            >
              Forget group in this browser
            </Button>
          )}
        </footer>
      </Card>
    </main>
  )
}

function CallbackDetails() {
  const { loopback, redirectHost } = interaction
  const raycastApp = redirectHost === raycastIosCallback
  const callback = (
    <p className="wrap-anywhere font-mono text-xs text-muted-foreground">
      Callback: {redirectHost}
    </p>
  )

  if (!loopback && !raycastApp) {
    return callback
  }

  return (
    <aside className="flex gap-2.5 rounded-lg border border-warning/25 bg-warning/5 p-3 text-xs">
      <Icon name="monitor" className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">
          {raycastApp ? 'Returns to the Raycast iPhone app' : 'Returns to this device'}
        </p>
        <p className="text-muted-foreground">
          {raycastApp
            ? "An app callback does not verify the client's identity. Continue only if you started this authorization in Raycast."
            : 'Continue only if you started this authorization.'}
        </p>
        {raycastApp ? (
          callback
        ) : (
          <p className="wrap-anywhere font-mono text-muted-foreground">{redirectHost}</p>
        )}
      </div>
    </aside>
  )
}

createRoot(root).render(
  <ThemeProvider>
    <ConsumerPage />
  </ThemeProvider>,
)
