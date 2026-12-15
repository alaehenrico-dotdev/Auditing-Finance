
type Value = unknown;
type Row = { id: number } & Record<string, unknown>;
type Incoming = { id?: number } & Record<string, unknown>;

const MAX_CHANGES = 40;
const SHOWN: Record<"Expense" | "Sale", [string, string][]> = {
  Expense: [["name", "name"], ["category", "category"], ["receiptNo", "receipt no."], ["amount", "amount"]],
  Sale: [["name", "name"], ["area", "area"], ["vehicle", "vehicle"], ["paymentType", "payment"], ["chequeInRemit", "cheque in remit"], ["ref", "ref"], ["amount", "amount"], ["estimated", "estimated"]],
};

const text = (v: Value) => (v === null || v === undefined ? "" : String(v).trim());
// "50" and "50.00" are the same amount
const same = (a: Value, b: Value) => text(a) === text(b) || (text(a) !== "" && text(b) !== "" && !Number.isNaN(Number(text(a))) && Number(text(a)) === Number(text(b)));

function diffLines(kind: "Expense" | "Sale", before: Row[], after: Incoming[], out: string[]) {
  const stored = new Map(before.map((r) => [r.id, r]));
  const kept = new Set<number>();
  for (const line of after) {
    const old = line.id === undefined ? undefined : stored.get(line.id);
    if (!old) { out.push(`${kind} added: ${text(line.name)} ${text(line.amount || line.estimated)}`.trim()); continue; }
    kept.add(old.id);
    for (const [field, label] of SHOWN[kind]) {
      if (!same(old[field], line[field])) out.push(`${kind} "${text(old.name)}": ${label} ${text(old[field]) || "empty"} -> ${text(line[field]) || "empty"}`);
    }
  }
  for (const r of before) if (!kept.has(r.id)) out.push(`${kind} removed: ${text(r.name)} ${text(r.amount)}`.trim());
}

/** What a save changed on the lines, in words, so the audit log can answer "who changed this from what". */
export function diffSave(
  before: { allowance: Value; expenses: Row[]; incomes: Row[] },
  after: { allowance: Value; expenses: Incoming[]; incomes: Incoming[] },
) {
  const all: string[] = [];
  if (!same(before.allowance, after.allowance)) all.push(`Starting cash ${text(before.allowance)} -> ${text(after.allowance)}`);
  diffLines("Expense", before.expenses, after.expenses, all);
  diffLines("Sale", before.incomes, after.incomes, all);
  return { changes: all.slice(0, MAX_CHANGES), moreChanges: Math.max(0, all.length - MAX_CHANGES) };
}
