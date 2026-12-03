BEGIN;

SET LOCAL lock_timeout = '5s';

-- Apply as the database owner on postgres-staging after the app migration.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.account_invitation,
  public.bot,
  public.bot_connection_grant,
  public.bot_token,
  public.collaborative_invitation,
  public.upstream_oauth_attempt,
  public.workspace_invitation_consent
TO patchbay_dev;

COMMIT;
