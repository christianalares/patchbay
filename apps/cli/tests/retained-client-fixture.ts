import { expect } from './installation.js'
import type { createPostgresDatabase } from './postgres-installation.js'

export type RetainedClientStore = Pick<
  Awaited<ReturnType<typeof createPostgresDatabase>>,
  'execute'
>

export async function retainClientAuthorization(store: RetainedClientStore, clientId: string) {
  // Model the NULL added by the migration for an existing authorization. Keep the
  // browser-issued grant, tokens, and session intact so the journey uses real OAuth.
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
