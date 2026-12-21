import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { flowFor } from "./lib/flowSteps";
import type { Role } from "./types";
import "./flow-guide.css";

/** Round help button (bottom left) that opens a step-by-step picture of how a sheet moves through the app. */
export function FlowGuide({ role }: { role: Role }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" className="flow-fab no-print" aria-label="How the app works" title="How the app works" onClick={() => setOpen(true)}>
        <span aria-hidden="true">?</span>
      </button>
      {open && createPortal(<FlowDialog role={role} onClose={() => { setOpen(false); button.current?.focus(); }} />, document.body)}
    </>
  );
}

function FlowDialog({ role, onClose }: { role: Role; onClose: () => void }) {
  const steps = flowFor(role);
  const [at, setAt] = useState(0);
  const step = steps[at];
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); }, []);
  const go = (n: number) => setAt(Math.min(steps.length - 1, Math.max(0, n)));

  return (
    <div className="dialog-back dialog-top no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.stopPropagation(); onClose(); }
        else if (e.key === "ArrowRight") go(at + 1);
        else if (e.key === "ArrowLeft") go(at - 1);
      }}>
      <section className="card dialog flow-box" role="dialog" aria-modal="true" aria-label="How the app works">
        <header className="flow-head">
          <h2>{role === "ADMIN" ? "How an admin works" : "How a sheet moves"}</h2>
          <button ref={close} type="button" className="ghost flow-close" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
        </header>
        <ol className="flow-rail" aria-label="Steps">
          {steps.map((s, i) => (
            <li key={s.title} className={i === at ? "on" : i < at ? "past" : ""}>
              <button type="button" aria-label={`Step ${i + 1}: ${s.title}`} aria-current={i === at ? "step" : undefined} onClick={() => setAt(i)}>{i + 1}</button>
            </li>
          ))}
        </ol>
        <div className="flow-step" key={at}>
          <div className="flow-pic" aria-hidden="true">
            <span className="flow-main"><Icon name={step.icon} size={56} /></span>
            <span className="flow-sat s1"><Icon name={step.around[0]} size={20} /></span>
            <span className="flow-sat s2"><Icon name={step.around[1]} size={20} /></span>
          </div>
          <div className="flow-copy">
            <p className="flow-count">Step {at + 1} of {steps.length}</p>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
            <ul className="flow-tips">
              {step.tips.map((t) => <li key={t}><Icon name="check" size={14} />{t}</li>)}
            </ul>
          </div>
        </div>
        <footer className="flow-actions">
          <button type="button" className="ghost dark" disabled={at === 0} onClick={() => go(at - 1)}><Icon name="back" />Back</button>
          {at < steps.length - 1
            ? <button type="button" onClick={() => go(at + 1)}>Next<Icon name="open" /></button>
            : <button type="button" onClick={onClose}>Done</button>}
        </footer>
      </section>
    </div>
  );
}
