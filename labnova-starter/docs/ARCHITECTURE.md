# Labnova — Architecture baseline

## Product modes
- Full LIS: laboratory workflow and administration.
- Connect Mode: integration adapter for existing laboratory software.

## Planned boundaries
- Web/PWA client (React + Vite) — UI prototype included. PWA/offline cache **not implemented**.
- Local API (NestJS) — only health endpoint included. Bind to loopback until authentication, TLS, and network authorization are implemented.
- PostgreSQL — Docker service defined, but no application schema or connection yet.
- Sync engine — not implemented. Plan transactional outbox/inbox, monotonic event IDs, retry with idempotency keys, audit trail, conflict handling, explicit medical-result approval states.
- Cloud — Firebase Realtime Database and Auth, not connected.
- Medical integration gateway — independent Node.js service planned, not implemented.
- No Firebase Cloud Functions.

## Planned medical domain
Tenants, branches, users, roles, patients, physicians, test catalog, orders, order items, samples, results, validation, report approvals, payments, inventory, QC, instruments, audit events, sync outbox/inbox.

## Safety milestones before pilot
Authentication/RBAC, tenant isolation, encrypted transport and storage, audit logging, backups/restore drill, clinical validation, QC workflows, result sign-off, LAN HTTPS and recovery, and conflict resolution. UI mock data must never be mistaken for clinical data.
