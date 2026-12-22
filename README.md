# Auditing & Finance System

Web version of the handwritten daily FINANCE REPORT sheet, built for full transparency:
every figure is computed on the server, every change is logged, and signed-off reports are locked.

**Stack:** React 18 + Vite + TypeScript (client) / Express + Prisma + MySQL (server), as an npm workspaces
monorepo with the same conventions as the Stocks Monitoring System.

## Setup

```bash
npm install --legacy-peer-deps
cp .env.example server/.env      # then set DATABASE_URL (a MySQL database you create) and JWT_SECRET
npm run db:migrate               # creates the schema
SEED_ADMIN_PASSWORD=... SEED_ENCODER_PASSWORD=... npm run seed   # users "admin" and "encoder"
npm run dev                      # API :4100, client :5174
npm run lint                     # finds bugs without running the code (CI runs it)
npm run test:api                 # money rules through the live API; needs an EMPTY seeded database (CI runs it)
npm run seed:dev                 # optional: demo sheets for a LOCAL database only (refuses anything else)
```

## Who does what

| Role | Can |
|---|---|
| **Encoder** | Open the day's sheet, save drafts, publish to the admin. Fixes a sheet the admin returned. |
| **Admin** | Sees published sheets only, plus a Dashboard (`/admin/dashboard`: sales, expenses, cash received vs expected, open cash advances, receipt gaps and recent activity). Approves, or returns with a reason. Can reopen an approved sheet with a reason. Also has a read-only **Audit log** (`/admin/audit`) of everything recorded, filterable by person, action and date (history of draft sheets stays hidden), and **Exports** (`/admin/exports`): CSV of sheet totals or every line for a date range, each kept in a history that can be downloaded again. Never edits lines, and cannot approve a sheet they prepared. |

**Print and Export PDF** (on any sheet) first ask what to include: this day, a week (Monday to Sunday) or a month, and the Prepared by name that goes on the paper. A week or month is every published or approved sheet the person can see in that period (an encoder: their own), printed back to back with all the details of each daily report, or as one PDF that is kept in the Exports history.

Lifecycle: `DRAFT -> PUBLISHED -> APPROVED`; the admin can send `PUBLISHED` or `APPROVED` back to `RETURNED`,
and the encoder republishes. One sheet per date. Every step is written to the append-only audit log.

## Core formula (`server/src/lib/reportMath.ts`)

```
Total Benta = every sale;  Cash Benta = sales paid in cash (GCash / bank / utang are recorded, not remitted)
Money Remit = Starting cash + Cash Benta + Cash in - Total Gastos + Sukli - Withdrawn   (gas is inside Gastos)
Starting cash = chosen on the Starting cash slip each day: the previous day's cash received (or its Money Remit while it is not approved yet), or a typed figure with a reason. A new day starts at zero (typed once on the very first sheet)
```

## Signed-in devices
**Settings > Devices** lists where your account is signed in (browser and system, address, last activity). Sign any one out, or all others; signing out also ends it on the server. A sign-in lasts 12 hours. Changing the password ends every device. Needs the `Session` table (migration `sessions`); sessions are never part of backups or restores.

## Email when a sheet is submitted
An admin sets the address in **Settings > Notifications** (Send test email checks it; empty turns it off). The server needs `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` in its `.env` (see `.env.example`); without `SMTP_HOST` nothing is sent. A mail failure never blocks a submit.

The same address also gets: a **morning email** (once a day from `DIGEST_HOUR`, Philippine time) listing days with no submitted sheet and sheets waiting over a day for approval, nothing on a quiet day (`DAILY_DIGEST=false` turns it off; `CLOSED_WEEKDAYS=0` keeps Sundays from counting as missing); a **backup problem** alert when the automatic or off-site backup fails (at most one per 12 hours); and a **server error** alert when the API answers 500 (at most one per hour, with only the method, path and first line of the error).

## Search
Both sheet lists (My sheets, and the admin list) have a search box and a date range: it finds a person, a sale or expense name, a reference or receipt number, a receipt photo’s file name, a slip number (`SL-000123`, `PN-000123` or just `123`) or an exact date (`2026-12-18`). Admins still never see drafts. Monitoring lists the days with no sheet submitted.

## Withdraw and passcode

Encoder or admin can take cash out of a sheet's expected Money Remit (any sheet that is not approved) from the **Withdraw** button under the
Money Remit. It needs the shared passcode, set in **Settings** (nobody can withdraw until one is set; an admin who forgot it can reset it there with their account password). A withdrawal records who, what for and
when; it is never deleted, only cancelled with a reason (also with the passcode).

## Overspend and paying back
When an expense is marked Done and more was spent than was given, the dialog shows **To be paid back to you** and asks for a reason in Remarks (a receipt is already required). The extra is stored on the line (`ExpenseLine.owedAmount`); it moves no cash and does not change Money Remit. It shows under **Owed to people** in the Withdraw panel of any sheet where withdrawals are allowed. **Pay back** there opens the Withdraw dialog with the amount and reason filled in; it is an ordinary passcode withdrawal on that sheet (so Money Remit drops through `expectedRemit`) that also records which expense it pays back. What is still owed is calculated: owed minus the payouts that were not cancelled, so cancelling a payout puts the amount back. An expense with a payout cannot be put back to Pending until the payout is cancelled. The dialog asks **Paid from**: Drawer cash (the default while the sheet has cash to take), Bank transfer, GCash, Payroll or Other. Anything but the drawer is only recorded against the expense (with a reference or note, the same passcode and an audit row `PAYBACK`): it closes the owed amount and takes nothing off any sheet's Money Remit. Cancelling it reopens the balance, like any payout.

## Backups

**Settings > Backups.** One `.zip` holds `database.json`, a readable `database.sql` and every receipt file (`uploads/`).
- Admin: full backup, download, and restore (password + typing RESTORE; a safety copy is taken first). Older-version backups restore; newer ones are refused. A restore never touches accounts, passwords or settings (the withdraw passcode).
- Admin **Fresh start** (same panel): password + typing RESET. Takes a full backup first, then clears sheets, lines, deposits, withdrawals and receipt records; accounts, settings, slips, exports and the audit log stay. Restoring that backup undoes it.
- Encoder: backup and download without accounts or the passcode hash; cannot restore.
- One **Back up now** button, with a choice of *Everything* (database and receipt photos) or *Database only*. It saves on the server and in a folder on the PC (pick one inside Documents the first time), and saves the same copy by itself at the end of every month while the app is open (the gear shows a red dot when one is due). `scripts/pull-backups.ps1` does the same from Windows Task Scheduler with no browser.
- `deploy/healthcheck.sh` (cron on the VPS) alerts a webhook when the app, the database or the backups look unhealthy (see `deploy/DATABASE.md`).
- The server also backs up daily and `deploy/deploy.sh` backs up before migrating. Settings: `BACKUP_DIR`, `AUTO_BACKUP`, `AUTO_BACKUP_HOURS` (see `.env.example`).
- Security headers for the site live in `deploy/security-headers.conf` (see `deploy/nginx.conf.example`).

## Layout

- `server/` Express API and Prisma schema (`prisma/schema.prisma`)
- `client/` React app
- `docs/` design notes
