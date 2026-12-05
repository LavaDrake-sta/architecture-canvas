import { useEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { LuRotateCcw, LuTerminal, LuX } from "react-icons/lu";

type Props = { projectId: string; folder: string | null; onClose: () => void };

// A real shell (PowerShell on Windows) in the project's folder, through a WebSocket to the backend.
export function TerminalPanel({ projectId, folder, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState(0); // bump to restart the shell
  const [state, setState] = useState<"connecting" | "open" | "closed">("connecting");

  useEffect(() => {
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: "Cascadia Mono, Consolas, ui-monospace, monospace",
      theme: { background: "#0f172a", foreground: "#e2e8f0", cursor: "#a5b4fc" },
      scrollback: 5000,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current!);
    fit.fit();

    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/api/projects/${projectId}/terminal?cols=${term.cols}&rows=${term.rows}`);
    setState("connecting");
    ws.onopen = () => {
      setState("open");
      term.focus();
    };
    ws.onmessage = (e) => term.write(typeof e.data === "string" ? e.data : "");
    ws.onclose = () => setState("closed");

    const input = term.onData((data) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "input", data })));
    const sendSize = () => {
      try {
        fit.fit();
      } catch {
        /* panel hidden */
      }
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
    };
    const ro = new ResizeObserver(sendSize);
    ro.observe(box.current!);

    return () => {
      ro.disconnect();
      input.dispose();
      ws.close();
      term.dispose();
    };
  }, [projectId, session]);

  return (
    <div className="terminal-panel">
      <div className="terminal-bar">
        <LuTerminal size={14} />
        <span>Terminal</span>
        <span className="terminal-path" title={folder ?? ""}>{folder ?? "(no project folder yet: workspace folder)"}</span>
        <span className={`run-dot ${state === "open" ? "done" : state === "connecting" ? "running" : "failed"}`} />
        <button className="icon-btn light" title="Restart shell" onClick={() => setSession((s) => s + 1)}><LuRotateCcw size={14} /></button>
        <button className="icon-btn light" title="Close" onClick={onClose}><LuX size={15} /></button>
      </div>
      <div className="terminal-box" ref={box} />
    </div>
  );
}
