import {
  consumerActionResultSchema,
  consumerClientLogoSchema,
  type consumerEnrollmentInputSchema,
  consumerInteractionPath,
  consumerInteractionSchema,
  failureSchema,
  githubAuthorizationSchema,
  raycastIosCallback,
} from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ClientLabel } from './components/dashboard/client-label'
import { ConsumerEnrollmentForm } from './components/forms/consumer-enrollment-form'
import { Button } from './components/ui/button'
import './styles.css'

const data = document.getElementById('consumer-data')
const root = document.getElementById('consumer-root')
if (!data?.textContent || !root) {
  throw new Error('Authorization page is unavailable')
}
const interaction = consumerInteractionSchema.parse(JSON.parse(data.textContent))
const defaults: typeof consumerEnrollmentInputSchema._input = { password: '' }

function requestInteraction(action: string, password?: string, signal?: AbortSignal) {
  return fetch(`${consumerInteractionPath(interaction.uid)}/${action}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Patchbay-Request': '1',
    },
    body: JSON.stringify({
      nonce: interaction.nonce,
      ...(password === undefined ? {} : { password }),
    }),
    signal: signal ?? null,
  })
}

function ConsumerPage() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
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

  async function act(action: string, password?: string) {
    setPending(true)
    setError(undefined)
    const [failure, location] = await tryCatch(async () => {
      const response = await requestInteraction(action, password)
      const rawResult: unknown = await response.json()

      if (action === 'sign-in' && response.ok) {
        return githubAuthorizationSchema.parse(rawResult).url
      }

      const result = consumerActionResultSchema.safeParse(rawResult)

      if (!response.ok || !result.success) {
        const failure = failureSchema.safeParse(rawResult)

        throw new Error(
          failure.success
            ? failure.data.error.message
            : 'Authorization could not be completed. Try again.',
        )
      }

      const location = new URL(result.data.location, window.location.origin)

      if (location.origin !== window.location.origin) {
        throw new Error('Start authorization again from this installation.')
      }

      return location.href
    })

    if (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Authorization could not be completed. Try again.',
      )
      setPending(false)

      return
    }

    window.location.assign(location)
  }

  return (
    <main className="mx-auto max-w-xl space-y-6 px-5 py-10">
      <p className="text-sm font-medium text-muted-foreground">Patchbay · Client authorization</p>
      <h1 className="text-2xl font-semibold">
        {interaction.stage === 'enroll'
          ? 'Enter your Enrollment Password'
          : interaction.stage === 'sign-in'
            ? 'Sign in to authorize this client'
            : interaction.stage === 'restart'
              ? 'Restart client authorization'
              : `Authorize ${interaction.clientName}`}
      </h1>
      <p className="break-all text-sm text-muted-foreground">{interaction.resource}</p>
      <div className="space-y-2">
        <ClientLabel label={interaction.clientName} icon={icon} wrap />
        <p className="break-all text-sm text-muted-foreground">
          Callback: {interaction.redirectHost}
        </p>
      </div>
      {interaction.loopback && (
        <p className="rounded-lg border p-3 text-sm">
          This client returns to a loopback address on your computer. Continue only if you started
          this authorization.
        </p>
      )}
      {interaction.redirectHost === raycastIosCallback && (
        <p className="rounded-lg border p-3 text-sm">
          This client returns directly to the Raycast iPhone app. An app callback does not verify
          the client&apos;s identity. Continue only if you started this authorization in Raycast.
        </p>
      )}
      {interaction.stage === 'enroll' ? (
        <ConsumerEnrollmentForm
          defaults={defaults}
          pending={pending}
          error={error}
          onSubmit={(password) => {
            void act('enroll', password)
          }}
        />
      ) : interaction.stage === 'sign-in' ? (
        <>
          <p>Use your Patchbay GitHub sign-in to review this authorization.</p>
          {(error || interaction.signInError) && (
            <p role="alert">{error ?? 'GitHub sign-in could not be completed.'}</p>
          )}
          <Button
            disabled={pending}
            onClick={() => {
              void act('sign-in')
            }}
          >
            Sign in with GitHub
          </Button>
        </>
      ) : interaction.stage === 'restart' ? (
        <>
          <p>
            Your GitHub session changed or ended. Start authorization again from your MCP client.
          </p>
          {error && <p role="alert">{error}</p>}
        </>
      ) : interaction.stage === 'personal-consent' ? (
        <>
          <p>Signed in as {interaction.githubLogin}</p>
          <p>
            This client can discover and call current and future tools in your Personal Workspace.
            It can act on your behalf using the provider accounts you connect there.
          </p>
          <p>
            This authorization follows your current grants in eligible Shared Workspaces. By
            default, that includes Workspaces you join later.
          </p>
          <p className="text-sm">
            {interaction.refresh
              ? 'You are approving continuing access. The client can renew its access for up to 365 days, with a 30-day inactivity limit. You can revoke it anytime in Clients.'
              : 'Access credentials expire within five minutes. You can revoke access sooner in Clients.'}
          </p>
          {error && <p role="alert">{error}</p>}
          <Button
            disabled={pending}
            onClick={() => {
              void act('approve')
            }}
          >
            Authorize client
          </Button>
        </>
      ) : (
        <>
          <h2 className="text-lg font-medium">{interaction.groupName}</h2>
          <p>
            This client can use this Access Group&apos;s current permissions. The Owner can add or
            remove Connections and tools later, including newly available tools allowed by the
            group&apos;s modes, without asking you again.
          </p>
          <section aria-label="Current permissions">
            <h3 className="font-medium">Current permissions</h3>
            {interaction.connections.length ? (
              <ul className="mt-2 space-y-2">
                {interaction.connections.map((item) => {
                  return (
                    <li key={item.id}>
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
          <p className="text-sm">
            {interaction.refresh
              ? 'You are approving continuing access. This client may refresh credentials for up to 365 days, with a 30-day inactivity limit. The Owner can revoke access sooner.'
              : 'Access credentials expire within five minutes. This client does not request continuing access.'}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap gap-3">
            <Button
              disabled={pending}
              onClick={() => {
                void act('approve')
              }}
            >
              Authorize client
            </Button>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => {
                void act('forget')
              }}
            >
              Forget group in this browser
            </Button>
          </div>
        </>
      )}
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() => {
          void act('cancel')
        }}
      >
        Cancel authorization
      </Button>
    </main>
  )
}
createRoot(root).render(<ConsumerPage />)
