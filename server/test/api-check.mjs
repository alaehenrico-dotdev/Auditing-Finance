// Runs the real server against a real, EMPTY, freshly seeded MySQL and checks the money rules through the API (`npm run test:api`; CI does this).
// Needs DATABASE_URL, SEED_ADMIN_PASSWORD and SEED_ENCODER_PASSWORD. Refuses a database that already has sheets.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";

const db = new PrismaClient();
if (await db.report.count()) { console.error("This database already has sheets. Use an empty one."); process.exit(1); }

const PORT = process.env.API_CHECK_PORT ?? "4177";
const B = `http://127.0.0.1:${PORT}/api`;
const files = await mkdtemp(join(tmpdir(), "finance-api-check-"));
const server = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, PORT, JWT_SECRET: randomBytes(48).toString("hex"), UPLOAD_DIR: join(files, "uploads"), BACKUP_DIR: join(files, "backups"), OFFSITE_BACKUP_DIR: "", SMTP_HOST: "", AUTO_BACKUP: "false", DAILY_DIGEST: "false" },
});
const cleanUp = async () => { const gone = new Promise((done) => server.once("exit", done)); if (server.exitCode === null && server.kill()) await gone; await rm(files, { recursive: true, force: true }); await db.$disconnect(); };
process.on("uncaughtException", (e) => { console.error(e); void cleanUp().finally(() => process.exit(1)); });
for (let i = 0; ; i++) {
  if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) break;
  if (i > 60 || server.exitCode !== null) throw new Error("The server did not start.");
  await new Promise((done) => setTimeout(done, 500));
}

let bad = 0;
const check = (name, ok, got) => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + JSON.stringify(got)?.slice(0, 260)}`); };
const call = async (tok, method, path, body) => {
  const form = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body && !form ? { "content-type": "application/json" } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { s: r.status, b: j };
};
await db.user.updateMany({ data: { mustChangePassword: false } });
const encoderPass = process.env.SEED_ENCODER_PASSWORD, adminPass = process.env.SEED_ADMIN_PASSWORD;
const login = async (u, p) => (await call(null, "POST", "/auth/login", { username: u, password: p })).b.token;
const E = await login("encoder", encoderPass), A = await login("admin", adminPass);
const day = (n) => `2030-03-${String(n).padStart(2, "0")}`;
const open = async (n) => (await call(E, "POST", "/reports", { date: day(n) })).b.report;
const save = (id, b) => call(E, "PUT", `/reports/${id}`, { expenses: [], incomes: [], ...b });
const exp = (amount, name = "Juan") => ({ name, category: "GAS", amount });
const sale = (amount, o = {}) => ({ name: "Maria", paymentType: "CASH", amount, ...o });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Holds the sheet's row lock, starts the request, changes the data under it, then lets go. */
const race = async (id, change, request) => {
  let res;
  await db.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM Report WHERE id = ${id} FOR UPDATE`; await change(tx); res = request(); await sleep(700); }, { timeout: 10000 });
  return res;
};
const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#cde" } }).png().toBuffer();
const form = (n, fields = {}, name = (i) => `r${i}.png`) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); for (let i = 0; i < n; i++) f.append("proofs", new Blob([png], { type: "image/png" }), name(i)); return f; };

// 1. starting cash comes from the server
let d1 = await open(1), r = await save(d1.id, { allowance: "500", startingChoice: d1.startingFrom ? "MANUAL" : null, startingNote: "test start", incomes: [sale("1000")] });
check("save works", r.s === 200, r);
r = await call(E, "POST", `/reports/${d1.id}/publish`); check("publish works", r.s === 200, r);
r = await call(A, "POST", `/reports/${d1.id}/approve`, { received: "1500" }); check("approve works", r.s === 200, r);
let d2 = await open(2);
r = await save(d2.id, { allowance: "999", startingChoice: "PREVIOUS", expenses: [exp("100")] });
check("Money Remit uses the server's starting cash (1500-100)", r.b.report?.allowance === "1500.00" && r.b.report?.totals.moneyRemit === "1400.00", [r.b.report?.allowance, r.b.report?.totals]);

let d3 = await open(3);
r = await save(d3.id, { startingChoice: "PREVIOUS", allowance: "0", incomes: [sale("50")] });
check("next day carries the previous remit", r.b.report?.allowance === "1400.00", r);
// 2. a previous sheet that ended negative
r = await save(d2.id, { allowance: "1500", startingChoice: "PREVIOUS", expenses: [exp("4000")] });
r = await call(E, "GET", `/reports/${d3.id}`);
check("the next day still opens after its previous remit went negative", r.s === 200 && r.b.report?.allowance === "0.00" && r.b.report?.startingMode === "CHOOSE", r);
r = await save(d3.id, { startingChoice: "PREVIOUS", allowance: "0", incomes: [sale("50")] });
check("autosave works with a negative previous remit", r.s === 200, r);
r = await call(E, "POST", `/reports/${d3.id}/publish`); check("submit asks for the starting cash", r.s === 422, r);
r = await save(d3.id, { startingChoice: "MANUAL", startingNote: "counted", allowance: "5", incomes: [sale("50")] });
r = await call(E, "POST", `/reports/${d3.id}/publish`); check("submit works with a typed start", r.s === 200, r);
let d4 = await open(4);
r = await save(d4.id, { startingChoice: "MANUAL", startingNote: "typed", allowance: "-5" }); check("typed negative start refused", r.s === 400, r);

// 3. pending estimated sale does not block submitting
r = await save(d4.id, { startingChoice: "MANUAL", startingNote: "typed", allowance: "10", incomes: [sale("0", { estimated: "300" }), sale("20")] });
r = await call(E, "POST", `/reports/${d4.id}/publish`); check("pending sale does not block submit", r.s === 200, r);
let line = r.b.report?.incomes[0] ?? (await call(E, "GET", `/reports/${d4.id}`)).b.report.incomes[0];

// 4. approval lands while Mark done is waiting
r = await race(d4.id, (tx) => tx.report.update({ where: { id: d4.id }, data: { status: "APPROVED", approvedAt: new Date(), receivedCash: 30 } }), () => call(E, "POST", `/reports/${d4.id}/incomes/${line.id}/done`, { amount: "300" }));
let after = await db.report.findUnique({ where: { id: d4.id } });
check("Mark done after a racing approval is refused", r.s === 409 && after.totalBenta.toFixed(2) === "20.00", [r, after.totalBenta]);

// 5. expense races
let d5 = await open(5); r = await save(d5.id, { startingChoice: "MANUAL", startingNote: "typed", allowance: "10", expenses: [exp("100"), exp("100", "Ana"), exp("100", "Ben")] });
let [x1, x2, x3] = r.b.report.expenses;
r = await race(d5.id, (tx) => tx.expenseLine.update({ where: { id: x1.id }, data: { amount: 50 } }), () => call(E, "POST", `/reports/${d5.id}/expenses/${x1.id}/liquidated`, { amount: "80" }));
check("progress is checked against the live amount", r.s === 400, r);
r = await race(d5.id, (tx) => tx.expenseLine.update({ where: { id: x1.id }, data: { status: "DONE" } }), () => call(E, "POST", `/reports/${d5.id}/expenses/${x1.id}/liquidated`, { amount: "10" }));
check("progress on a line just marked Done is a 409", r.s === 409, r);
const slips = await call(E, "POST", "/slips/batches", { count: 8 }); 
let free = (await call(E, "GET", "/slips/available")).b; free = (free.slips ?? free.ids ?? free.available ?? free);
const slip = () => { const x = free.shift(); return String(typeof x === "object" ? x.id : x); };
r = await race(d5.id, (tx) => tx.expenseLine.update({ where: { id: x2.id }, data: { amount: 50 } }), () => call(E, "POST", `/reports/${d5.id}/expenses/${x2.id}/settle`, form(1, { done: "true", slip: slip(), returned: "80", note: "sukli" })));
check("sukli is checked against the live amount", r.s === 400, [slips, r]);
r = await call(E, "POST", `/reports/${d5.id}/expenses/${x2.id}/settle`, form(1, { done: "true", slip: slip(), returned: "20", note: "sukli" }));
check("mark done works, spent = given - sukli", r.s === 200 && r.b.line.liquidatedAmount === "30.00", r);

// 6. receipts: limit under two uploads at once, names, removal
const up = () => call(E, "POST", `/reports/${d5.id}/expenses/${x3.id}/proofs`, form(6, {}, (i) => `Niño ${i}.png`));
const both = await Promise.all([up(), up()]);
const have = await db.proofFile.findMany({ where: { expenseLineId: x3.id } });
check("two uploads at once both go through (no limit on how many receipts)", have.length === 12 && both.map((x) => x.s).join() === "200,200", [both.map((x) => x.s), have.length]);
check("receipt names keep their accents", have[0]?.originalName.startsWith("Niño"), have[0]?.originalName);
r = await race(d5.id, (tx) => tx.expenseLine.update({ where: { id: x3.id }, data: { status: "DONE" } }), () => call(E, "DELETE", `/reports/${d5.id}/expenses/${x3.id}/proofs/${have[0].id}`));
check("a receipt cannot be taken off a line just marked Done", r.s === 409 && (await db.proofFile.findUnique({ where: { id: have[0].id } })).removedAt === null, r);
await db.expenseLine.update({ where: { id: x3.id }, data: { status: "PENDING" } });
r = await call(E, "DELETE", `/reports/${d5.id}/expenses/${x3.id}/proofs/${have[0].id}`); check("a receipt can be taken off a Pending line", r.s === 200 && r.b.proofs.length === have.length - 1, r);
r = await call(E, "POST", `/reports/${d5.id}/expenses/${x3.id}/capture`); const tok = r.b.token; check("QR link", r.s === 201, r);
r = await call(null, "POST", `/capture/${tok}`, form(1)); check("phone photo arrives", r.s === 200, r);
r = await race(d5.id, (tx) => tx.expenseLine.update({ where: { id: x3.id }, data: { status: "DONE" } }), () => call(null, "POST", `/capture/${tok}`, form(1))); check("phone photo on a closed line is a 409", r.s === 409, r);

// 7. removing a draft that was just submitted
let d6 = await open(6);
r = await race(d6.id, (tx) => tx.report.update({ where: { id: d6.id }, data: { status: "PUBLISHED" } }), () => call(E, "DELETE", `/reports/${d6.id}`));
check("a sheet just submitted is not deleted", r.s === 409 && !!(await db.report.findUnique({ where: { id: d6.id } })), r);
let d7 = await open(7); r = await call(E, "DELETE", `/reports/${d7.id}`); check("an empty draft can be removed", r.s === 200, r);

// 8. other
r = await call(E, "GET", "/reports/%E0%A4%A"); check("a malformed address is a 400", r.s === 400, r);
r = await call(A, "GET", "/audit/facets"); check("audit facets", r.s === 200 && r.b.actions.includes("SAVE") && new Set(r.b.actions).size === r.b.actions.length, r);
r = await call(A, "GET", "/reports?limit=5"); check("list rows", r.s === 200 && r.b.reports.every((x) => x.totals.moneyRemit && x.preparedBy.name && x.no > 0 && !("expenses" in x)), r);
r = await call(A, "POST", "/passcode/reset", { newPasscode: "4321", password: adminPass }); check("passcode set", r.s === 200, r);
r = await call(A, "POST", `/reports/${d3.id}/cash-ins`, { name: "Float", amount: "25", passcode: "4321" }); check("deposit", r.s === 201, r);
// 9. security
const trail = (action) => db.auditLog.count({ where: { action } });
let n0 = await trail("LOGIN_FAILED");
r = await call(null, "POST", "/auth/login", { username: "encoder", password: "wrong-one" }); await sleep(200);
check("a failed sign-in is refused and recorded", r.s === 401 && (await trail("LOGIN_FAILED")) === n0 + 1 && (await trail("LOGIN")) > 0, r);
r = await call(null, "POST", "/auth/login", { username: "nobody", password: "wrong-one" }); check("an unknown name gets the same answer", r.s === 401 && r.b.error === "Wrong username or password.", r);
n0 = await trail("PASSCODE_FAILED");
r = await call(E, "POST", `/reports/${d3.id}/withdrawals`, { amount: "5", reason: "test", passcode: "9999" }); check("a wrong passcode is refused and recorded", r.s === 403 && (await trail("PASSCODE_FAILED")) === n0 + 1, r);
r = await call(E, "POST", `/reports/${d3.id}/withdrawals`, { amount: "5", reason: "test", passcode: "4321" }); check("the right passcode still withdraws", r.s === 201, r);
const w = await db.withdrawal.findFirst({ where: { reportId: d3.id } });
r = await call(A, "POST", `/reports/${d3.id}/withdrawals/${w.id}/void`, { reason: "mistake", passcode: "4321" }); check("a withdrawal can be cancelled", r.s === 200, r);
r = await call(A, "POST", "/backups", { receipts: true }); const bk = r.b.backup?.name;
const dl = async (t, p) => { const x = await fetch(B + p, { headers: { authorization: `Bearer ${t}` } }); await x.arrayBuffer(); return x; };
let x = await dl(A, `/backups/${bk}/download`); check("a backup download works and is recorded", x.status === 200 && (await trail("BACKUP_DOWNLOAD")) > 0, x.status);
x = await dl(E, `/backups/${bk}/download`); check("an encoder cannot take a full backup", x.status === 404, x.status);
r = await call(A, "POST", "/exports", { kind: "summary", from: day(1), to: day(9) }); x = await dl(A, `/exports/${r.b.export?.id}/download`); check("an export download is recorded", x.status === 200 && (await trail("EXPORT_DOWNLOAD")) > 0, [r, x.status]);
x = await dl(E, "/reports"); check("answers are not cached", x.headers.get("cache-control") === "no-store", x.headers.get("cache-control"));
const pf = await db.proofFile.findFirst({ where: { removedAt: null, expenseLineId: x2.id } });
x = await dl(E, `/proofs/${pf.id}`); check("a receipt opens and is not cached", x.status === 200 && x.headers.get("cache-control") === "no-store", [x.status, x.headers.get("cache-control")]);
r = await call(null, "POST", "/capture/" + "A".repeat(43), form(1)); check("a made-up phone link is refused", r.s === 404, r);
r = await call(A, "POST", `/reports/${d3.id}/return`, { reason: "please check" }); check("return works", r.s === 200 && r.b.report.status === "RETURNED", r);
r = await call(E, "POST", `/reports/${d3.id}/publish`); r = await call(A, "POST", `/reports/${d3.id}/approve`, {}); r = await call(A, "POST", `/reports/${d3.id}/reopen`, { reason: "fix a line" }); check("reopen works", r.s === 200 && r.b.report.status === "RETURNED", r);
r = await call(E, "POST", "/auth/change-password", { currentPassword: encoderPass, newPassword: "Password123!" }); check("an easy password is refused", r.s === 400 && /easy to guess/.test(r.b.error), r);
// 10. the same withdrawal or deposit sent twice (a lost reply) counts once
const d8 = await open(8);
await save(d8.id, { startingChoice: "MANUAL", startingNote: "typed", allowance: "100", incomes: [sale("900")] });
r = await call(E, "POST", `/reports/${d8.id}/publish`);
const key = () => randomBytes(16).toString("hex");
const remit = async () => { const x = await db.report.findUnique({ where: { id: d8.id } }); return [x.moneyRemit.toFixed(2), x.totalWithdrawn.toFixed(2), x.cashIn.toFixed(2)].join(); };
const take = { amount: "600", reason: "supplies", passcode: "4321", requestKey: key() };
const twice = await Promise.all([1, 2].map(() => call(E, "POST", `/reports/${d8.id}/withdrawals`, take)));
check("the same withdrawal sent twice at once is taken once", twice.every((x) => x.s === 201) && (await remit()) === "400.00,600.00,0.00", [twice, await remit()]);
r = await call(E, "POST", `/reports/${d8.id}/withdrawals`, { ...take, amount: "50" }); check("a changed amount under the same key is refused", r.s === 409 && /600.00 was already recorded/.test(r.b.error), r);
r = await call(E, "POST", `/reports/${d8.id}/withdrawals`, { ...take, amount: "50", requestKey: key() }); check("a new withdrawal is still recorded", r.s === 201 && (await remit()) === "350.00,650.00,0.00", [r, await remit()]);
r = await call(E, "POST", `/reports/${d8.id}/withdrawals`, { amount: "50", reason: "old app", passcode: "4321" }); check("an app without keys still works", r.s === 201 && (await remit()) === "300.00,700.00,0.00", r);
const put = { name: "Float", amount: "25", passcode: "4321", requestKey: key() };
for (const _ of [1, 2]) r = await call(A, "POST", `/reports/${d8.id}/cash-ins`, put);
check("the same deposit sent twice is added once", r.s === 201 && (await remit()) === "325.00,700.00,25.00", [r, await remit()]);
r = await call(E, "POST", `/reports/${d8.id}/withdrawals`, { ...take, requestKey: "%" }); check("a malformed key is refused", r.s === 400, r);
x = await dl(A, "/reports"); check("every answer has a reference", /^[0-9a-f]{8}$/.test(x.headers.get("x-request-id") ?? ""), x.headers.get("x-request-id"));

// Every stored remit equals its parts.
const off = (await db.report.findMany()).filter((x) => ![d5.id].includes(x.id) && !x.allowance.plus(x.cashBenta).plus(x.cashIn).minus(x.totalGastos).plus(x.totalRemitted).minus(x.totalWithdrawn).equals(x.moneyRemit));
check("every Money Remit equals its parts", off.length === 0, off.map((x) => [x.id, x.allowance, x.moneyRemit]));
console.log(bad ? `${bad} FAILED` : "ALL PASS");
await cleanUp();
process.exit(bad ? 1 : 0);
