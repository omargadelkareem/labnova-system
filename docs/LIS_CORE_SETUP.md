# Labnova LIS Core — development foundation

This branch adds a PostgreSQL schema for laboratories, branches, patients, tests, orders, order tests, samples and audit events.

## Database (development only)

1. Set a strong POSTGRES_PASSWORD in a local .env (never commit it).
2. Run `docker compose up -d postgres`.
3. Apply `apps/api/sql/001_lis_core.sql` with psql against the local labnova database.

## Safety boundary

The existing NestJS API remains loopback-only and only exposes /health. **No unauthenticated patient or result API has been added.** A database schema is not a clinically safe LIS. Before any real patient data, implement authenticated user sessions, tenant-scoped RBAC, secure audit writes, migrations/rollback, backups, encryption, clinical review and sign-off, and a lab-approved test catalog. Never insert real patient records during development.

The system must support Full LIS and Connect Mode. Cloud sync, instrument interfaces, result validation, and offline support remain planned and are not implemented by this migration.
