# 0035. Share PostgreSQL configuration across app processes

Developers need to run the dashboard locally against an already claimed staging database. Requiring a private key file per checkout and exclusive ownership for the entire server lifetime prevents that workflow.

Use `DATABASE_URL` for PostgreSQL and `AUTH_SECRET` for stable application key material. The database stores installation identity, operator setup and the key verifier. Patchbay derives Better Auth's secret and the keys protecting Connection credentials for their respective purposes. Rotating the database password leaves that material intact. GitHub sign-in takes `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` for the process's dashboard origin.

Generate a random secret once for a fresh database. To upgrade a database with encrypted credentials, stop its servers and privately configure `AUTH_SECRET` as the exact 64 hexadecimal characters encoding the existing 32-byte `installation.key`. Preserve the original protected file and database backup during cutover. A different secret fails verification.

Compatible app processes hold shared PostgreSQL session locks and coordinate changes to live authorization across processes. Offline maintenance and upgrades of established schemas retain exclusive access. This updates the [local custody decision](0012-installation-key-custody-and-lifecycle.md) for environment-configured PostgreSQL. [ADR 0039](0039-retire-sqlite.md) extends this configuration to all supported installations.
