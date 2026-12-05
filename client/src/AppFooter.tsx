/** A plain dark footer with a film-grain texture. Not printed. */
export function AppFooter() {
  return (
    <footer className="app-foot no-print">
      <span className="app-foot-brand"><img src="/alaeh-logo.png" alt="" />Ala Eh Product Ventures</span>
      <span>Auditing &amp; Finance System</span>
      <span>© {new Date().getFullYear()}</span>
    </footer>
  );
}
