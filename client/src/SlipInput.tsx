import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { AvailableSlips } from "./hooks/useAvailableSlips";
import { formatSlip, parseSlip, SLIP_STATE_TEXT, slipState, suggestSlips, type SlipKind } from "./lib/slips";

/**
 * A slip-number box that searches the unused slips as you type (type "12" to see SL-000012, SL-000120, ...), lets you
 * pick with the mouse or the arrow keys + Enter, and says right away whether the number is an unused slip.
 */
export function SlipInput({ value, onChange, available, taken, mine, disabled, label, autoFocus, onBlur, kind = "CASH_ADVANCE" }: {
  /** Which slips this box is for: SL- (cash advance) or PN- (Pumasok na Pera). */
  kind?: SlipKind;
  value: string;
  onChange: (v: string) => void;
  /** Unused slips; null while loading or offline (nothing is then claimed about the number). */
  available: AvailableSlips | null;
  /** Slips already chosen on other lines of the same sheet. */
  taken?: ReadonlySet<number>;
  /** Slips this sheet already holds (saved on its lines): they are no longer "unused" on the server but are still fine here. */
  mine?: ReadonlySet<number>;
  disabled?: boolean;
  label: string;
  autoFocus?: boolean;
  onBlur?: () => void;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const showList = open && !disabled && available !== null;
  // The page is scaled with CSS zoom on very large screens; the list lives in that same scaled body.
  const zoom = showList ? parseFloat(getComputedStyle(document.body).zoom) || 1 : 1;
  // A locked box (a Done line) shows its slip as it is: the number is used by this very line, so it is not checked.
  const usable = useMemo(() => (available ? (mine && mine.size ? new Set([...available.set, ...mine]) : available.set) : null), [available, mine]);
  const state = disabled ? "empty" : slipState(value, usable, taken);
  const options = useMemo(() => (showList && available ? suggestSlips(available.list, value, taken, 8) : []), [showList, available, value, taken]);

  // The list was fetched when the sheet opened, so slips generated since then are missing. Ask again when the box is
  // entered, and once more when a typed number is not found (it may have just been generated).
  const refresh = available?.refresh;
  useEffect(() => {
    if (state !== "unavailable" || !refresh) return;
    const t = setTimeout(refresh, 400);
    return () => clearTimeout(t);
  }, [state, value, refresh]);

  // The list is drawn at the page level (the sheet tables scroll sideways and would clip it) and follows the box.
  useLayoutEffect(() => {
    if (!showList) return;
    const place = () => input.current && setRect(input.current.getBoundingClientRect());
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [showList, value]);

  const pick = (id: number) => {
    onChange(formatSlip(id, kind));
    setOpen(false);
    input.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && showList && options.length > 0) {
      e.preventDefault();
      pick(options[Math.min(active, options.length - 1)]);
    } else if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  const typedDigits = value.replace(/\D/g, "").replace(/^0+/, "");
  const mark = (id: number) => {
    const s = formatSlip(id, kind);
    const at = typedDigits ? s.lastIndexOf(typedDigits) : -1;
    if (at < 0) return s;
    return <>{s.slice(0, at)}<mark>{s.slice(at, at + typedDigits.length)}</mark>{s.slice(at + typedDigits.length)}</>;
  };

  return (
    <span className={`slip-input ${state === "ok" ? "is-ok" : state === "empty" || state === "unknown" ? "" : "is-bad"}`}>
      <input
        ref={input}
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        placeholder={disabled ? "Auto" : formatSlip(123, kind)}
        role="combobox"
        aria-label={label}
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && options.length ? `${listId}-${active}` : undefined}
        aria-invalid={state === "invalid" || state === "unavailable" || state === "duplicate"}
        title={SLIP_STATE_TEXT[state] || undefined}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => { setOpen(true); refresh?.(); }}
        onBlur={() => {
          setOpen(false);
          // A complete number is tidied to the printed form (42 -> SL-000042).
          const id = parseSlip(value);
          if (id !== null && value !== formatSlip(id, kind)) onChange(formatSlip(id, kind));
          onBlur?.();
        }}
        onKeyDown={onKey}
      />
      {state === "ok" && <span className="slip-glyph ok" aria-hidden="true" title={SLIP_STATE_TEXT.ok}>✓</span>}
      {(state === "invalid" || state === "unavailable" || state === "duplicate") && <span className="slip-glyph bad" role="img" aria-label={SLIP_STATE_TEXT[state]} title={SLIP_STATE_TEXT[state]}>!</span>}
      {showList && rect && createPortal(
        <ul id={listId} role="listbox" className="slip-list no-print" style={{ top: (rect.bottom + 2) / zoom, left: rect.left / zoom, minWidth: Math.max(rect.width, 150) / zoom }}>
          {options.length === 0 ? (
            <li className="slip-none" role="presentation">{available!.list.length === 0 ? "No unused slips. Generate more on the Slips page." : `No unused slip matches "${value.trim()}".`}</li>
          ) : options.map((id, i) => (
            <li
              key={id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "on" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(id)}
            >
              {mark(id)}
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </span>
  );
}
