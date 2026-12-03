# Backend Debug Findings Report

**Project:** Auditing & Finance System (`server` API, Express + Prisma + MySQL)
**Scope:** every route in `server/src/routes`, `middleware/auth.ts`, `config.ts`, `app.ts`, `lib/schemas.ts`, `lib/workflow.ts`, `prisma/seed.ts`; dependency audit; client checked only for XSS sinks and sign-out behaviour.
**Last updated:** 2026-12-03
**Investigator:** Claude
**Progress:** Complete with remaining risks

## Summary

| Severity | Open | Fixed (verified) | Accepted risk |
|---|---|---|---|
| Critical | 0 | 0 | 0 |
| High | 0 | 2 | 0 |
| Medium | 0 | 4 | 1 |
| Low | 0 | 1 | 1 |

No critical issues were found. The two High findings were concurrency holes that could let a locked (published or approved) sheet change after the admin saw it. All are fixed and verified against a running API on a scratch port, against the real dev database, using sheets dated 2090 that were deleted afterwards.

## Scope and coverage

- **Examined:** all server routes and middleware, input schemas, workflow rules, seed script, `.env.example`, `.gitignore`, `npm audit --omit=dev` (0 vulnerabilities), client search for `dangerouslySetInnerHTML` / `innerHTML` / `eval` (none).
- **Not examined:** a production deployment (reverse proxy, TLS, headers as served), the Docker/MySQL configuration beyond `docker-compose.yml` naming, load behaviour, the service worker's security model beyond "API responses are never cached".
- **Assumptions:** the API is served to a browser through an HTTPS reverse proxy in production. Local dev runs on 127.0.0.1.
- **Verification environment:** Windows, Node 20.20, MySQL 8.4 (dev container), API on port 4101 started with `tsx`, the repo's `server/.env`.

## Findings

### F-001: Impossible dates silently became a different day
- **Severity:** Medium (wrong-day sheet in a financial record; easy to hit by typo or a crafted request)
- **Area:** API / validation · **Source:** code review · **Status:** Fixed (verified)
- **Location:** `server/src/lib/schemas.ts` `createBody`, used by `POST /api/reports`

**Evidence:** `new Date("2026-02-31T00:00:00.000Z")` is accepted by the pattern `YYYY-MM-DD` and evaluates to 2026-03-03. A sheet for "Feb 31" would have been created and stored as March 3 while the audit row said Feb 31.
**Root cause:** the date was checked by a regex and `isNaN` only, and `Date` rolls impossible days over.
**Fix:** `isRealDate` round-trips the parsed date back to the same string; `createBody` refuses anything else with "That date does not exist."
**Verification:** `npm test` (23 server tests pass). New tests in `schemas.test.ts` cover 2026-02-31, 2027-02-29, 2026-04-31, month 13 and 00, day 00, and accept leap day 2028-02-29. Live check: `POST /api/reports {"date":"2090-02-31"}` returns 400.

### F-002: A save could land on a sheet that had just been published
- **Severity:** High (a locked sheet could change after the admin was shown it)
- **Area:** API / concurrency · **Source:** code review · **Status:** Fixed (verified)
- **Location:** `PUT /api/reports/:id` (`applySave` in `routes/reports.ts`)

**Root cause:** the "is this sheet editable" check ran before the transaction, and the write inside the transaction did not re-check. A save in flight while Publish committed was applied to a PUBLISHED sheet.
**Fix:** the final report update in `applySave` is now `updateMany` with `status IN (DRAFT, RETURNED)`; if it matches nothing the whole transaction rolls back and the caller gets 409 "This sheet was just published or approved...".
**Verification:** `sec.mjs` fires `publish` and a `PUT` with different data at the same instant on six sheets, three full runs: no 5xx, and the published snapshot always equals what is stored.

### F-003: Publish snapshotted data that could be stale
- **Severity:** High (the audit snapshot is the evidence of what the admin saw; it could differ from what was published)
- **Area:** API / concurrency / audit integrity · **Source:** found while verifying F-002 (the first verification run failed on this) · **Status:** Fixed (verified)
- **Location:** `POST /api/reports/:id/publish`

**Root cause:** the sheet was read, validated and snapshotted before the transaction; a save committing in between meant the published content differed from the snapshot.
**Fix:** publish now takes the row first (status-filtered `updateMany`), then re-reads, validates and snapshots inside the same transaction. A concurrent save waits for the lock and then fails its own status check (F-002). Incomplete sheets roll the status change back and still return 422 with the problem list.
**Verification:** same `sec.mjs` race test: failed once before this fix, then 11/11 on three consecutive runs after it. Existing unit tests unaffected (23 pass).

### F-004: Losing an approve / return / reopen / publish race returned 500
- **Severity:** Medium (two admins clicking at once, or a double click, showed "Something went wrong")
- **Area:** API · **Source:** code review · **Status:** Fixed (verified)
- **Location:** `approve`, `sendBack` (return/reopen), `publish` routes

**Root cause:** the status-filtered update correctly allowed only one winner, but the loser threw a fake `PrismaClientKnownRequestError` that nothing caught, so the error handler answered 500.
**Fix:** the loser throws `LineError` (409) and each route turns it into "Someone else just handled this sheet. Reload."
**Verification:** `sec.mjs` sends two approves at once: always one 200 and one 409 (three runs).

### F-005: Malformed request bodies returned 500
- **Severity:** Low (noise in logs, misleading errors, hides real faults)
- **Area:** API · **Source:** code review · **Status:** Fixed (verified)
- **Location:** `server/src/app.ts` error handler; report id parsing in `loadVisible`

**Root cause:** broken JSON and an over-1 MB body surfaced as a generic 500; a report id like `99999999999` passed `Number.isInteger` and reached Prisma, which rejected it as a 500.
**Fix:** the handler maps `entity.parse.failed` to 400 and `entity.too.large` to 413; ids must be 1..2147483647.
**Verification:** live: broken JSON 400, 1.2 MB body 413, ids `99999999999` and `-5` both 400.

### F-006: JWT algorithm not pinned and weak signing secret accepted
- **Severity:** Medium (defence in depth; a short secret lets anyone mint a token for any user or role)
- **Area:** security · **Source:** code review · **Status:** Fixed (verified)
- **Location:** `middleware/auth.ts`, `config.ts`

**Fix:** tokens are signed and verified with `HS256` only; the server refuses to start if `JWT_SECRET` is under 32 characters (the dev secret is 64). `.env.example` documents this.
**Verification:** live: an `alg: none` token claiming ADMIN gets 401. The dev server starts with the existing secret.

### F-007: Login rate limit counted successful logins and ignored proxies
- **Severity:** Medium (a shared office IP could lock everyone out; behind a reverse proxy every user shares the proxy's IP, so one person's mistakes block all)
- **Area:** security / availability · **Source:** hit during testing, then code review · **Status:** Fixed (verified)
- **Location:** `routes/auth.ts`, `app.ts`, `config.ts`

**Fix:** only failed attempts count (`skipSuccessfulRequests`); a new optional `TRUST_PROXY` setting (hops) makes Express use the real client IP behind a proxy.
**Verification:** live: 25 successful logins in a row all succeed; 22 wrong-password attempts end in 429.

### F-008: Cached sheets and unsaved drafts stay on the device after sign-out
- **Severity:** Low · **Area:** client / privacy · **Source:** code review · **Status:** Accepted risk
- **Location:** `client/src/lib/draftStore.ts`, `auth.tsx`

Sign-out removes the token and user but keeps the offline copies, because they hold unsaved work and offline use is a requirement. Copies are keyed per user id and are not shown to another account. Anyone with access to the browser profile could still read them from storage. **Owner/decision:** product owner; revisit if the sheet is used on shared computers.

### F-009: Sign-in token is kept in `localStorage`
- **Severity:** Medium (stolen if any script ever runs on the page) · **Area:** security · **Source:** code review · **Status:** Accepted risk
- **Location:** `client/src/auth.tsx`

No XSS sinks exist in the client today and the CSP from `helmet` applies to the API only. Moving to an `HttpOnly` cookie needs CSRF protection and a change to the offline design; not done here. **Owner/decision:** product owner.

## Remaining risks

- F-008 and F-009 above (accepted).
- Two tabs or devices editing the same draft: the last save wins (documented design; the app warns when a restored draft is older than the server copy).
- No password change, per-account lockout or two-factor sign-in exists yet.
- Production behaviour (TLS, proxy headers, `TRUST_PROXY` value) was not tested.

## Verification commands

- `npm run typecheck` and `npm test` (23 server, 8 client): all pass.
- Live script (kept outside the repo): publish/save race ×6, double approve, bad JSON, oversized body, bad ids, `alg: none`, rate limit. 11/11 on three runs.
- `npm audit --omit=dev`: 0 vulnerabilities.
