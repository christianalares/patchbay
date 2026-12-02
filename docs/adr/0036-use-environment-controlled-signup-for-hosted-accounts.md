# 0036. Use environment-controlled signup for hosted accounts

A hosted User signs in with GitHub and lands on Connections. Their first successful signup creates a Personal Workspace. The first User receives the same authority as subsequent Users. Hosted accounts have no installation claim or operator recovery journey.

`ALLOW_SIGNUP=true` permits account creation with a verified primary GitHub email. With `false`, the configured app owner can bootstrap their account and everyone else needs an invitation. Returning users can always sign in with their linked GitHub identity. The deployment designates its sole app owner through `PATCHBAY_APP_OWNER_GITHUB_ID`, matched against GitHub’s stable numeric user ID. An unset ID disables account-only invite issuance. Account order, username and Workspace roles confer no app ownership.

The App Owner manages account invitations in Profile. Workspace Owners manage their Workspace Invitations, and Workspace Admins manage the invitations they issued. Both types use single-use links that expire after seven days. The issuer can restrict a link to a verified GitHub email. A link without an email can be redeemed by whoever has it and meets GitHub verification requirements.

An Account Invitation authorizes signup only through its link. Registration records redemption in the transaction that creates the User and Personal Workspace. A Workspace Invitation also creates the invited membership and initial Connection Grants in that transaction. Existing Users confirm explicitly before joining a workspace. The dashboard shows redemption time, supports revoking live links, and lets authorized issuers delete inactive entries. Earlier account invitations based on email alone must be reissued as links.

Each process applies its environment policy without writing the flag into the shared database. The legacy name `SIGNUPS_ENABLED` selects the same policy. If both names are set they must agree. Configure the same owner ID on processes serving the same installation.

The Railway launcher defaults to closed signup. Local development against that database sets the variable explicitly in the shared `.env`. Self-hosted collaborative installations that omit it retain their operator-managed signup and recovery flows. Both deployment styles can use PostgreSQL as described in [ADR 0034](0034-use-postgres-for-saas-and-self-hosting.md).
