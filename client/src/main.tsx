import "./fonts.css";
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
