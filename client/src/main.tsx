import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { pruneOldCopies } from "./lib/draftStore";
import { applyTheme, currentTheme } from "./lib/theme";
import { registerServiceWorker } from "./pwa";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

applyTheme(currentTheme());
pruneOldCopies();
registerServiceWorker();
