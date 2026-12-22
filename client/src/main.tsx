import "./fonts.css";
// Every page's styles load up front, in this order: finance-report.css also dresses the sign-in page, and a stylesheet
// arriving later with a lazy page would override shell.css.
import "./dashboard.css";
import "./flow-guide.css";
import "./slips.css";
import "./pages/reimbursements.css";
import "./capture.css";
import "./print-sheet.css";
import "./finance-report.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import { pruneOldCopies } from "./lib/draftStore";
import { applyTheme, currentTheme } from "./lib/theme";
import { registerServiceWorker } from "./pwa";
import "./shell.css";
import "./login.css";
import "./loaders.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary><App /></ErrorBoundary>
  </React.StrictMode>,
);

applyTheme(currentTheme());
pruneOldCopies();
registerServiceWorker();
