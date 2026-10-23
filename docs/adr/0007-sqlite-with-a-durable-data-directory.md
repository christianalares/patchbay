# Use SQLite with a durable data directory

The first version uses SQLite through Drizzle and keeps installation state in a persistent data directory, avoiding a required external database service. The same single-instance server runs directly on a computer or in a container, with a persistent volume for cloud deployments. Docker packaging and a Railway template use this architecture; multi-replica shared writes and ephemeral-only hosting are outside this initial storage model.

The user accepted SQLite and requested Docker/Railway deployment options on 2026-10-23. Database driver, durable key storage, backup/restore, image builds, and deployment-template details remain to be designed and verified.
