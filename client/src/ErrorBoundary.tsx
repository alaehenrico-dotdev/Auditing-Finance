import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * If a screen crashes, show a message instead of a blank page. Anything typed is already kept on this device
 * (lib/draftStore.ts), so reloading brings it back.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("Screen crashed:", error, info.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page" role="alert" style={{ maxWidth: 520, margin: "80px auto", textAlign: "center", display: "grid", gap: 12 }}>
        <h1>Something went wrong on this page</h1>
        <p>Your entries are kept on this device and will be there when you reload.</p>
        <p><button onClick={() => window.location.reload()}>Reload the page</button></p>
      </main>
    );
  }
}
