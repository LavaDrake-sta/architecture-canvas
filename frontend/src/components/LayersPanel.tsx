import { useState } from "react";
import { LuTrash2 } from "react-icons/lu";
import type { Block } from "../api";
import { KIND_ORDER, KINDS } from "../kinds";

type Props = {
  blocks: Block[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
};

// Every block on the canvas, grouped by kind, like layers in an image editor.
export function LayersPanel({ blocks, selectedId, onSelect, onRename, onDelete }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const commit = (id: string) => {
    const name = draft.trim();
    if (name) onRename(id, name);
    setEditing(null);
  };

  if (blocks.length === 0) {
    return <p className="muted small">No blocks yet. Drag one from the palette.</p>;
  }

  return (
    <div className="layers">
      {KIND_ORDER.filter((k) => blocks.some((b) => b.kind === k)).map((kind) => {
        const meta = KINDS[kind];
        const Icon = meta.icon;
        const group = blocks.filter((b) => b.kind === kind);
        return (
          <div key={kind} className="layers-group">
            <div className="layers-group-title">
              <Icon size={14} color={meta.color} /> {meta.label} <span className="muted">({group.length})</span>
            </div>
            {group.map((b) =>
              editing === b.id ? (
                <input
                  key={b.id}
                  className="layers-rename"
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => commit(b.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commit(b.id);
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              ) : (
                <div
                  key={b.id}
                  className={`layers-item${b.id === selectedId ? " active" : ""}`}
                  onClick={() => onSelect(b.id)}
                  onDoubleClick={() => {
                    setEditing(b.id);
                    setDraft(b.name);
                  }}
                  title="Click to select, double-click to rename"
                >
                  <span className="layers-name">{b.name}</span>
                  <button
                    className="icon-btn"
                    title="Delete block"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(b.id);
                    }}
                  >
                    <LuTrash2 size={13} />
                  </button>
                </div>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}
