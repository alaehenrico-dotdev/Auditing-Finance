# Auditing & Finance System

npm workspaces monorepo: `server` (Express + Prisma + MySQL, ESM/Node16) and `client` (React 18 + Vite).
Sibling of the Stocks Monitoring System (`../Monitoring System`); keep conventions aligned.

## Rules
- Money is `Prisma.Decimal` / `Decimal(12,2)`. Never use JS floats for amounts.
- Totals, expected remit and variance are computed server-side (`server/src/lib/reportMath.ts`); never trust client values.
- `AuditLog` is append-only. No hard deletes of reports or lines (`onDelete: Restrict`).
- Roles: ENCODER (fills in, publishes) and ADMIN (approves/returns, never edits lines, cannot approve own sheet). Rules live in `server/src/lib/workflow.ts`.
- Status flow: DRAFT -> PUBLISHED -> APPROVED; admin can RETURN (published) or REOPEN (approved) with a required reason. PUBLISHED/APPROVED sheets are read-only for everyone.
- One report per date (`reportDate` is unique). Admins never see DRAFT sheets.
- Every state change and save writes an `AuditLog` row inside the same transaction.
- Dev ports: API 4100, client 5174 (Monitoring uses 4000/5173).

## Commands
`npm run dev`, `npm run typecheck`, `npm test`, `npm run db:migrate`.
