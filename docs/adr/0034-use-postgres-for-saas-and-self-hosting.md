# 0034: Use PostgreSQL for SaaS and self-hosting

Use PostgreSQL for the hosted product, self-hosting, and their development and CI environments so they share one schema and migration path. Run SaaS against managed PostgreSQL and ship one Docker Compose setup with Patchbay and PostgreSQL for self-hosting on both a home machine and a server. Port storage in a dedicated milestone before the SaaS launch, with a tested migration from the existing [SQLite installation](0007-sqlite-with-a-durable-data-directory.md) that preserves encrypted Connection credentials.

[ADR 0039](0039-retire-sqlite.md) supersedes the requirement to migrate and recover SQLite installations.
