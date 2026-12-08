export type WorkspaceConnectionAuthority = {
  workspaceId: string
  userId: string
  sessionId: string
  epoch: string
  assertWorkspace: (access: 'read' | 'manage') => void
}
