# 0039: Retire SQLite

The hosted PostgreSQL installation is the only live installation. Standardize serving, self-hosting, development, and CI on PostgreSQL with `DATABASE_URL` and `AUTH_SECRET` so Patchbay has one runtime and migration history. Retire the planned home cutover, SQLite backup support, and SQLite-only capabilities, including installation-level Owner and Access Group administration.
