import { Icon, type IconName } from "./Icon";

export function Field({ label, icon, children }: { label: string; icon?: IconName; children: React.ReactNode }) {
  return (
    <label className={icon ? "field field-icon" : "field"} title={icon ? label : undefined}>
      {icon ? <span><Icon name={icon} size={15} /><span className="field-text">{label}</span></span> : <span>{label}</span>}
      {children}
    </label>
  );
}

export function Sign({ label, name, note }: { label: string; name: string; note?: string }) {
  return (
    <div className="sign">
      <div className="sign-name">{name || " "}</div>
      <span>{label}{note ? ` · ${note}` : ""}</span>
    </div>
  );
}
