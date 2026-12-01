import { randomUUID } from 'node:crypto'
import { tryCatch } from '@patchbay/utils'
import type { WorkspaceConnectionAuthority } from './connection-authority.js'

export type WorkspaceCall = {
  workspaceId: string
  userId: string | null
  clientLabel?: string
  actor: string
  connection: string
  tool: string
}
type Entry = WorkspaceCall & {
  id: string
  at: number
  outcome: 'Completed' | 'Failed' | 'Outcome unknown'
}

export function createWorkspaceActivity() {
  const entries: Entry[] = []
  return {
    async observe<T extends { kind: string; value: unknown }>(
      operation: (identify: (call: WorkspaceCall) => void) => Promise<T>,
    ) {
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
        entries.unshift({ ...observed.call, id: randomUUID(), at: Date.now(), outcome })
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
      await authority.assertWorkspace(manage ? 'manage' : 'read')
      return entries
        .filter(
          (entry) =>
            entry.workspaceId === authority.workspaceId &&
            (manage || entry.userId === authority.userId),
        )
        .map(({ userId, workspaceId: _, ...entry }) => ({
          ...entry,
          own: userId === authority.userId,
        }))
    },
  }
}
