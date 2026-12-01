import { randomUUID } from 'node:crypto'
import type { WorkspaceConnectionAuthority } from './connection-authority.js'

type Call = {
  workspaceId: string
  userId: string | null
  actor: string
  connection: string
  tool: string
}
type Entry = Call & { id: string; at: number; outcome: 'Completed' | 'Failed' | 'Outcome unknown' }

export function createWorkspaceActivity() {
  const entries: Entry[] = []
  return {
    record(call: Call, error: Error | null, toolError: boolean) {
      const uncertain = error && 'mayHaveExecuted' in error && error.mayHaveExecuted === true
      entries.unshift({
        ...call,
        id: randomUUID(),
        at: Date.now(),
        outcome: uncertain ? 'Outcome unknown' : error || toolError ? 'Failed' : 'Completed',
      })
      entries.length = Math.min(entries.length, 250)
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
