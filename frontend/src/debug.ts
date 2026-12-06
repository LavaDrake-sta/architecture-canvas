// Collects errors while we experiment, so we always know where things fail.
// - React crashes (from ErrorBoundary), uncaught errors and rejected promises in the page
// - server errors (5xx) and "can't reach the server" from api.ts
// Each one is shown in the Debug panel (bottom-left) and also sent to the backend,
// which prints it in the "4. Backend: run" terminal next to the server's own errors.

export type DebugEntry = {
  id: number;
  at: string;
  kind: "crash" | "error" | "server" | "network";
  where: string; // component, request ("POST /projects/..") or "page"
  message: string;
  detail: string; // stack trace / component stack / response body
};

const entries: DebugEntry[] = [];
const listeners = new Set<() => void>();
let nextId = 1;
let snapshot: DebugEntry[] = [];

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getEntries() {
  return snapshot;
}

export function clearEntries() {
  entries.length = 0;
  snapshot = [];
  listeners.forEach((l) => l());
}

export function report(e: Omit<DebugEntry, "id" | "at">) {
  const entry = { ...e, id: nextId++, at: new Date().toLocaleTimeString() };
  entries.push(entry);
  if (entries.length > 100) entries.shift();
  snapshot = [...entries];
  listeners.forEach((l) => l());
  console.warn(`[debug] ${entry.kind} in ${entry.where}: ${entry.message}`);
  // Tell the backend too (best effort; never report a failure of this call itself).
  fetch("/api/debug/client-error", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: entry.kind, where: entry.where, message: entry.message, detail: entry.detail.slice(0, 8000) }),
  }).catch(() => undefined);
}

export function describe(err: unknown): { message: string; detail: string } {
  if (err instanceof Error) return { message: err.message, detail: err.stack ?? "" };
  return { message: String(err), detail: "" };
}

export function entryText(e: DebugEntry) {
  return `[${e.at}] ${e.kind} in ${e.where}\n${e.message}\n${e.detail}`.trim();
}

let installed = false;
export function installGlobalHandlers() {
  if (installed) return;
  installed = true;
  window.addEventListener("error", (ev) => {
    const d = describe(ev.error ?? ev.message);
    report({ kind: "error", where: ev.filename ? `page (${ev.filename.split("/").pop()}:${ev.lineno})` : "page", ...d });
  });
  window.addEventListener("unhandledrejection", (ev) => {
    report({ kind: "error", where: "page (unhandled promise)", ...describe(ev.reason) });
  });
}
