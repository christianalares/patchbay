# 0036. Use environment-controlled signup for hosted accounts

A hosted User signs in with GitHub and lands on Connections. Their first successful signup creates a Personal Workspace. The first User receives the same authority as subsequent Users. Hosted accounts have no installation claim or operator recovery journey.

`SIGNUPS_ENABLED=true` permits account creation with a verified GitHub email. `false` allows the first verified GitHub user to create an account when the database has no users. Once a user exists, only existing users can sign in. The server checks for a user inside the registration transaction, so concurrent callbacks across app processes can admit only one first user. Each process applies the policy for its environment without writing it into the shared database. The hosted login has no API for changing this setting.

The Railway launcher defaults to closed signup. Local development against that database sets the variable explicitly in the shared `.env`. Self-hosted collaborative installations that omit it retain their operator-managed signup and recovery flows. Both deployment styles can use PostgreSQL as described in [ADR 0034](0034-use-postgres-for-saas-and-self-hosting.md).
