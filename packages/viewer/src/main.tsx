import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@xyflow/react/dist/style.css";
import "./styles/tokens.css";
import "./styles/layout.css";
import "./styles/canvas.css";
import "./styles/inspector.css";
import "./styles/modals.css";
import { App } from "./App";

declare global {
  interface Window {
    __BP_CLEAN_HTML__?: string;
  }
}

// Capture the clean unmounted HTML shell BEFORE React mutates the DOM,
// so offline single-file re-export never snapshots rendered React state.
window.__BP_CLEAN_HTML__ = `<!doctype html>\n${document.documentElement.outerHTML}`;

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>
);
