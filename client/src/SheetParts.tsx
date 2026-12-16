export function Sign({ label, name, note }: { label: string; name: string; note?: string }) {
  return (
    <div className="sign">
      <div className="sign-name">{name || " "}</div>
      <span>{label}{note ? ` · ${note}` : ""}</span>
    </div>
  );
}
