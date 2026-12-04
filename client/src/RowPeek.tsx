import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

interface Peek { top: number; left: number; width: number; above: boolean; items: { label: string; value: string }[] }

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Reads a table cell as plain text: what is typed in a field, the chosen option, or the visible words. */
function cellText(td: HTMLElement): { value: string; cut: boolean } {
  const input = td.querySelector<HTMLInputElement>("input:not([type=file])");
  if (input) return { value: clean(input.value), cut: input.scrollWidth > input.clientWidth + 1 };
  const select = td.querySelector<HTMLSelectElement>("select");
  if (select) return { value: clean(select.selectedOptions[0]?.text ?? ""), cut: false };
  if (td.classList.contains("status-cell")) {
    const parts = Array.from(td.querySelectorAll(".sr-only, .slip-tag")).map((n) => clean(n.textContent ?? ""));
    return { value: parts.filter(Boolean).join(" · "), cut: td.scrollWidth > td.clientWidth + 1 };
  }
  const clone = td.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("button, .no-print").forEach((n) => n.remove());
  return { value: clean(clone.textContent ?? ""), cut: td.scrollWidth > td.clientWidth + 1 };
}

/**
 * While the mouse rests on a ledger row whose text is cut off, a card floats beside it with every value on that row in
 * full. Nothing in the table moves or resizes. Mouse and wide screens only (phones already show each row as a card).
 */
export function RowPeek() {
  const [peek, setPeek] = useState<Peek | null>(null);

  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (min-width: 821px)").matches) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: HTMLElement | null = null;
    const hide = () => { clearTimeout(timer); current = null; setPeek(null); };

    const show = (tr: HTMLElement) => {
      const heads = Array.from(tr.closest("table")?.querySelectorAll("thead th") ?? []).map((h) => clean(h.textContent ?? ""));
      let anyCut = false;
      const items: Peek["items"] = [];
      Array.from(tr.children).forEach((td, i) => {
        const el = td as HTMLElement;
        if (el.classList.contains("no") || el.classList.contains("x") || el.classList.contains("ctr")) return;
        const { value, cut } = cellText(el);
        if (cut) anyCut = true;
        if (value && heads[i]) items.push({ label: heads[i], value });
      });
      if (!anyCut || items.length === 0) return setPeek(null);
      const r = tr.getBoundingClientRect();
      const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
      const above = r.bottom + 160 > window.innerHeight && r.top > 180;
      setPeek({ top: (above ? r.top - 6 : r.bottom + 6) / zoom, left: Math.max(8, r.left) / zoom, width: r.width / zoom, above, items });
    };

    const over = (e: MouseEvent) => {
      const tr = (e.target as HTMLElement | null)?.closest?.("table.ledger tbody tr") as HTMLElement | null;
      if (tr === current) return;
      hide();
      if (!tr || tr.querySelector(".empty-row")) return;
      current = tr;
      timer = setTimeout(() => current && show(current), 280);
    };
    const away = (e: MouseEvent) => { if (!(e.relatedTarget as HTMLElement | null)?.closest?.("table.ledger tbody tr")) hide(); };

    document.addEventListener("mouseover", over);
    document.addEventListener("mouseout", away);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", hide, true);
    document.addEventListener("mousedown", hide, true);
    return () => {
      hide();
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mouseout", away);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", hide, true);
      document.removeEventListener("mousedown", hide, true);
    };
  }, []);

  if (!peek) return null;
  return createPortal(
    <dl className="row-peek no-print" style={{ left: peek.left, top: peek.top, minWidth: Math.min(peek.width, 360), transform: peek.above ? "translateY(-100%)" : undefined }} aria-hidden="true">
      {peek.items.map((it) => (<div key={it.label}><dt>{it.label}</dt><dd>{it.value}</dd></div>))}
    </dl>,
    document.body,
  );
}
