import { useState, useSyncExternalStore } from "react";
import { LuBug, LuCopy, LuTrash2, LuX } from "react-icons/lu";
import { clearEntries, entryText, getEntries, subscribe } from "../debug";

// A small bug button (bottom-left) that appears once something went wrong.
export function DebugPanel() {
  const entries = useSyncExternalStore(subscribe, getEntries);
  const [open, setOpen] = useState(false);
  if (!entries.length) return null;
  return (
    <div className="debug-dock" dir="ltr">
      {open && (
        <div className="debug-panel">
          <div className="debug-head">
            <LuBug size={14} /> <strong>Errors ({entries.length})</strong>
            <button className="icon-btn" title="Copy all" onClick={() => navigator.clipboard?.writeText(entries.map(entryText).join("\n\n----\n\n"))}><LuCopy size={13} /></button>
            <button className="icon-btn" title="Clear" onClick={() => { clearEntries(); setOpen(false); }}><LuTrash2 size={13} /></button>
            <button className="icon-btn" title="Close" onClick={() => setOpen(false)}><LuX size={13} /></button>
          </div>
          <div className="debug-list">
            {[...entries].reverse().map((e) => (
              <details key={e.id} className={`debug-item ${e.kind}`}>
                <summary><span className="debug-kind">{e.kind}</span> <span className="muted">{e.at}</span> {e.where}: {e.message}</summary>
                {e.detail && <pre>{e.detail}</pre>}
              </details>
            ))}
          </div>
        </div>
      )}
      <button className="debug-btn" onClick={() => setOpen((o) => !o)} title="Errors caught while you worked">
        <LuBug size={14} /> {entries.length}
      </button>
    </div>
  );
}
