import { useState } from "react";
import { Icon } from "./Icon";
import { CashInDialog, type CashInInput } from "./CashInDialog";
import { WithdrawDialog } from "./WithdrawDialog";
import { formatPeso, toCents } from "./lib/money";
import type { Withdrawal } from "./types";

export type WithdrawInput = { amount: string; reason: string; passcode: string };

interface Props {
  withdrawals: Withdrawal[];
  /** Expected Money Remit in centavos: the most that can be withdrawn. */
  maxCents: number;
  /** Absent when this person cannot withdraw on this sheet (for example it is approved). */
  onWithdraw?: (v: WithdrawInput) => Promise<string | null>;
  onVoid?: (id: number, v: WithdrawInput) => Promise<string | null>;
  /** Admin only: adds a deposit to the sheet. Absent for everyone else. */
  onCashIn?: (v: CashInInput) => Promise<string | null>;
}

const stamp = (iso: string) => new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });

/** The Withdraw button under the Money Remit, and the sheet's withdrawals (cancelled ones stay, struck through). */
export function WithdrawPanel({ withdrawals, maxCents, onWithdraw, onVoid, onCashIn }: Props) {
  const [open, setOpen] = useState(false);
  const [cashing, setCashing] = useState(false);
  const [voiding, setVoiding] = useState<Withdrawal | null>(null);
  if (!onWithdraw && !onCashIn && withdrawals.length === 0) return null;
  return (
    <div className="withdraw">
      {(onWithdraw || onCashIn) && (
        <div className="wd-actions">
          {onWithdraw && (
            <button type="button" className="withdraw-btn" onClick={() => setOpen(true)} disabled={maxCents <= 0}>
              <Icon name="wallet" />Withdraw
            </button>
          )}
          {onCashIn && (
            <button type="button" className="withdraw-btn" onClick={() => setCashing(true)}>
              <Icon name="cashin" />Deposit
            </button>
          )}
        </div>
      )}
      {withdrawals.length > 0 && (
        <ul className="wd-list" aria-label="Withdrawals">
          {withdrawals.map((w) => (
            <li key={w.id} className={w.voidedAt ? "void" : ""}>
              <span className="wd-main">
                <strong>- ₱ {formatPeso(toCents(w.amount))}</strong> {w.reason}
                <small className="muted"> · {w.by.name} ({w.by.role === "ADMIN" ? "Admin" : "Encoder"}) · {stamp(w.at)}{w.voidedAt && ` · cancelled: ${w.voidReason}`}</small>
              </span>
              {onVoid && !w.voidedAt && <button type="button" className="mini link" onClick={() => setVoiding(w)}><Icon name="undo" />Cancel</button>}
            </li>
          ))}
        </ul>
      )}
      {cashing && onCashIn && <CashInDialog onSubmit={onCashIn} onClose={() => setCashing(false)} />}
      {open && onWithdraw && <WithdrawDialog mode="withdraw" maxCents={maxCents} onSubmit={onWithdraw} onClose={() => setOpen(false)} />}
      {voiding && onVoid && (
        <WithdrawDialog mode="void" summary={`₱ ${formatPeso(toCents(voiding.amount))} for "${voiding.reason}".`} onSubmit={(v) => onVoid(voiding.id, v)} onClose={() => setVoiding(null)} />
      )}
    </div>
  );
}
