import { randomUUID } from 'node:crypto'
import { activityClientMetadataSchema } from '@patchbay/contracts'
import { isOperationError, tryCatch } from '@patchbay/utils'
import { clientLogoNames } from './client-logo-catalog.js'
import type { WorkspaceConnectionAuthority } from './connection-authority.js'

export type WorkspaceCall = {
  workspaceId: string
  userId: string | null
  clientId?: string
  clientLabel?: string
  actor: string
  connection: string
  tool: string
}
type Entry = WorkspaceCall &
  typeof activityClientMetadataSchema._output & {
    id: string
    at: number
    durationMs: number
    code: string | null
    outcome: 'Completed' | 'Failed' | 'Outcome unknown'
  }

const bundledClientLogos = new Set(['claudecode', 'codex', 'raycast'])

export function createWorkspaceActivity(
  clientRegistration?: (
    id: string,
  ) => Record<string, unknown> | undefined | Promise<Record<string, unknown> | undefined>,
) {
  const entries: Entry[] = []

  async function clientLogo(id: string) {
    const [error, registration] = await tryCatch(() => clientRegistration?.(id))

    return error
      ? undefined
      : clientLogoNames(registration).find((name) => bundledClientLogos.has(name))
  }

  return {
    async observe<T extends { kind: string; value: unknown }>(
      metadata: typeof activityClientMetadataSchema._input,
      operation: (identify: (call: WorkspaceCall) => void) => Promise<T>,
    ) {
      const client = activityClientMetadataSchema.parse(metadata)
      const started = performance.now()
      const observed: { call?: WorkspaceCall } = {}
      const [error, result] = await tryCatch(() =>
        operation((call) => {
          observed.call = call
        }),
      )
      if (observed.call) {
        const uncertain = error && 'mayHaveExecuted' in error && error.mayHaveExecuted === true
        const returned = result?.value
        const toolError =
          returned &&
          typeof returned === 'object' &&
          'isError' in returned &&
          returned.isError === true
        const outcome = uncertain ? 'Outcome unknown' : error || toolError ? 'Failed' : 'Completed'
        const code = error ? (isOperationError(error) ? error.code : 'INTERNAL_ERROR') : null

        entries.unshift({
          ...observed.call,
          ...client,
          id: randomUUID(),
          at: Date.now(),
          durationMs: Math.round(performance.now() - started),
          outcome,
          code,
        })
        entries.length = Math.min(entries.length, 250)
      }
      if (error) {
        throw error
      }
      return result
    },
    async list(
      authority: Omit<WorkspaceConnectionAuthority, 'assertWorkspace'> & {
        assertWorkspace(access: 'read' | 'manage'): void | Promise<void>
      },
      manage: boolean,
    ) {
      // A member's own calls and the workspace-wide view both require live membership.
      const access = manage ? 'manage' : 'read'
      await authority.assertWorkspace(access)
      const calls = entries.filter((entry) => {
        return (
          entry.workspaceId === authority.workspaceId &&
          (manage || entry.userId === authority.userId)
        )
      })
      const logos = new Map<string, ReturnType<typeof clientLogo>>()
      const items = await Promise.all(
        calls.map(async ({ userId, workspaceId: _, clientId, ...entry }) => {
          if (clientId && !logos.has(clientId)) {
            logos.set(clientId, clientLogo(clientId))
          }

          return {
            ...entry,
            clientLogo: clientId ? ((await logos.get(clientId)) ?? null) : null,
            own: userId === authority.userId,
          }
        }),
      )
      await authority.assertWorkspace(access)

      return items
    },
  }
}
