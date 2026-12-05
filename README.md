# Labnova — initial development starter

This is **pre-alpha** foundation, not a production medical system. The web dashboard uses explicitly labeled sample data and local-only React state. No patient data persistence, authentication, clinical workflow, PWA offline capability, database schema, or Firebase integration is implemented yet.

## Requirements
Node.js 20+, npm, Docker Desktop (optional for PostgreSQL).

## Start the UI
```bash
npm install
npm run dev:web
```
Open http://localhost:5173

## Start the local API (separate terminal)
```bash
npm run dev:api
```
Check http://127.0.0.1:3001/health

## Optional database container
```bash
cp .env.example .env
# Set a strong password in .env
 docker compose up -d postgres
```

The database is not connected to the API yet. Do not expose PostgreSQL or the local API to the internet.

## Repository structure
- apps/web — bilingual dashboard UI prototype
- apps/api — NestJS local API starter
- docs/ARCHITECTURE.md — agreed architecture and next milestones

## Next implementation increment
1. PostgreSQL schema and migrations for tenant/branch/user/patient/test/order.
2. Auth and role-based access, tenant isolation, audit logs.
3. Real patient/order workflow and local API integration.
4. PWA, LAN HTTPS, transactional sync engine and cloud integration.
