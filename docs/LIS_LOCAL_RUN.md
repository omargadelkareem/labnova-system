# Labnova LIS Core — local development walkthrough

This is a **development prototype**, not a clinical production system. Never use real patient information.

## Requirements
- Node.js / npm
- Docker Desktop running PostgreSQL container

## Setup
1. From repository root run `npm install`.
2. Create a local root `.env` with `POSTGRES_PASSWORD=<strong-random-password>`. This is read by Docker Compose.
3. Run `docker compose up -d postgres`.
4. Apply `apps/api/sql/001_lis_core.sql` to the labnova database with psql, for example:
   `docker compose exec -T postgres psql -U labnova -d labnova < apps/api/sql/001_lis_core.sql` (PowerShell redirection differs; alternatively pipe `Get-Content apps/api/sql/001_lis_core.sql -Raw | docker compose exec -T postgres psql -U labnova -d labnova`).
5. Seed a **development-only** lab and branch with:
   `INSERT INTO laboratories(name,mode) VALUES ('Demo Laboratory','full_lis') RETURNING id;`
   `INSERT INTO branches(laboratory_id,name) VALUES ('<returned-lab-uuid>','Main Branch');`
   Run these with psql. Do not reuse the placeholder literally.
6. In the API terminal, set environment variables `DATABASE_URL=postgresql://labnova:<url-encoded-password>@127.0.0.1:5432/labnova`, `LABNOVA_LAB_ID=<returned-lab-uuid>`, and `LABNOVA_DEV_API_KEY=<strong-random-key>`. In PowerShell: `$env:VARIABLE='value'`. Do not commit credentials.
7. Run `npm run dev:api`.
8. In another terminal run `npm run dev:web`, open `http://localhost:5173/lis` and enter the development key. Create patients and tests before creating orders.

## Implemented
- Tenant-aware database constraints for patients, tests, orders, branches and samples.
- Local API endpoints: GET/POST /patients, GET/POST /tests, GET /branches, GET/POST /orders, GET /health.
- Atomic order creation with lab-scoped validation and audit event creation.
- Development UI at /lis, Vite proxy to loopback-only API.

## Not yet implemented / security warnings
- **DEV KEY IS NOT REAL USER AUTHENTICATION.** This system is limited to a local development machine. No LAN/public access.
- No RBAC, clinical results, sign-off, inventory, sync, barcode printing, QC, audit identity, formal migrations or backup automation.
- PostgreSQL permissions and API lab scoping are not a substitute for audited tenant isolation.
- Do not use real patient records, clinical decisions, or issue real reports.
