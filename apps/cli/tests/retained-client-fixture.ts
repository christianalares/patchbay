import { join } from 'node:path'
import Database from 'better-sqlite3'
import { expect } from './installation.js'
import type { createPostgresDatabase } from './postgres-installation.js'

export type RetainedClientStore =
  | string
  | Pick<Awaited<ReturnType<typeof createPostgresDatabase>>, 'execute'>

export async function retainClientAuthorization(store: RetainedClientStore, clientId: string) {
  // Model the NULL added by the migration for an existing authorization. Keep the
  // browser-issued grant, tokens, and session intact so the journey uses real OAuth.
  if (typeof store === 'string') {
    const database = new Database(join(store, 'patchbay.sqlite'), { fileMustExist: true })
    try {
      const { changes } = database
        .prepare(
          `UPDATE user_client_authorization
           SET connection_grants = NULL, auto_include_shared_workspaces = 1
           WHERE client_id = ? AND connection_grants = '{}' AND revoked_at IS NULL`,
        )
        .run(clientId)
      expect(changes).toBe(1)
    } finally {
      database.close()
    }

    return
  }

  expect(clientId).toMatch(/^[a-zA-Z0-9_-]+$/)
  await store.execute(`DO $$
    DECLARE changed integer;
    BEGIN
      UPDATE user_client_authorization
      SET connection_grants = NULL, auto_include_shared_workspaces = true
      WHERE client_id = '${clientId}' AND connection_grants = '{}'::jsonb AND revoked_at IS NULL;
      GET DIAGNOSTICS changed = ROW_COUNT;
      IF changed <> 1 THEN
        RAISE EXCEPTION 'Expected one active fixture authorization';
      END IF;
    END $$`)
}
