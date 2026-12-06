import React from "react";
import ReactDOM from "react-dom/client";
import "@xyflow/react/dist/style.css";
import "./styles.css";
import App from "./App";
import { DebugPanel } from "./components/DebugPanel";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { installGlobalHandlers } from "./debug";

installGlobalHandlers();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary name="the app">
      <App />
    </ErrorBoundary>
    <DebugPanel />
  </React.StrictMode>
);
