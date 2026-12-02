# 0036. Use environment-controlled signup for hosted accounts

A hosted User signs in with GitHub and lands on Connections. Their first successful signup creates a Personal Workspace. The first User receives the same authority as subsequent Users. Hosted accounts have no installation claim or operator recovery journey.

`ALLOW_SIGNUP=true` permits account creation with a verified GitHub email. With `false`, a new account needs an operator-issued invitation, including on an empty database. Existing users can sign in with their linked GitHub identity. An operator can issue a seven-day invitation to a primary email address from the installation CLI. Registration consumes the matching invitation in the transaction that creates the account and Personal Workspace. A signup invitation grants only admission to Patchbay. Shared Workspace membership has its own invitation and acceptance flow.

Each process applies its environment policy without writing the flag into the shared database. The legacy name `SIGNUPS_ENABLED` selects the same policy. If both names are set they must agree. The hosted login has no API for changing this setting or issuing account invitations.

The Railway launcher defaults to closed signup. Local development against that database sets the variable explicitly in the shared `.env`. Self-hosted collaborative installations that omit it retain their operator-managed signup and recovery flows. Both deployment styles can use PostgreSQL as described in [ADR 0034](0034-use-postgres-for-saas-and-self-hosting.md).
