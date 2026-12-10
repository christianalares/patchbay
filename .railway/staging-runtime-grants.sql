BEGIN;

SET LOCAL lock_timeout = '5s';

-- Apply as the database owner on postgres-staging after the app migration.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.account_invitation,
  public.collaborative_invitation,
  public.personal_skill,
  public.upstream_oauth_attempt,
  public.user_client_skill_access,
  public.workspace_invitation_consent
TO patchbay_dev;

COMMIT;
