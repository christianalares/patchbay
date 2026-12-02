# 0036. Use environment-controlled signup for hosted accounts

A hosted User signs in with GitHub and lands on Connections. Their first successful signup creates a Personal Workspace. The first User receives the same authority as subsequent Users. Hosted accounts have no installation claim or operator recovery journey.

`ALLOW_SIGNUP=true` permits account creation with a verified primary GitHub email. With `false`, the configured app owner can bootstrap their account and everyone else needs an invitation. Returning users can always sign in with their linked GitHub identity. The deployment designates its sole app owner through `PATCHBAY_APP_OWNER_GITHUB_ID`, matched against GitHub’s stable numeric user ID. An unset ID disables account-only invite issuance. Account order, username and Workspace roles confer no app ownership.

The app owner can issue seven-day account invitations from Profile. Registration consumes the invitation for the verified primary email and creates the Personal Workspace in one transaction. Workspace Owners and Admins can issue a Workspace Invitation for a role within their authority. A matching verified email and the recipient’s action to continue with GitHub authorize first-time registration and membership in the invited Workspace in one transaction. Existing users explicitly accept after verifying their GitHub account.

Each process applies its environment policy without writing the flag into the shared database. The legacy name `SIGNUPS_ENABLED` selects the same policy. If both names are set they must agree. Configure the same owner ID on processes serving the same installation.

The Railway launcher defaults to closed signup. Local development against that database sets the variable explicitly in the shared `.env`. Self-hosted collaborative installations that omit it retain their operator-managed signup and recovery flows. Both deployment styles can use PostgreSQL as described in [ADR 0034](0034-use-postgres-for-saas-and-self-hosting.md).
