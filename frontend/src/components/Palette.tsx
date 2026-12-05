import { useState } from "react";
import { LuChevronDown, LuChevronRight, LuSearch } from "react-icons/lu";
import type { BlockKind } from "../api";
import { CATEGORIES, DRAG_MIME, KIND_ORDER, KINDS } from "../kinds";

type Props = { onAdd: (kind: BlockKind) => void };

// All component types, by category. Drag one onto the canvas, or click to drop it in the middle.
export function Palette({ onAdd }: Props) {
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Record<string, boolean>>({ security: true, ops: true, external: true });
  const q = query.trim().toLowerCase();
  const match = (kind: BlockKind) =>
    !q || kind.includes(q) || KINDS[kind].label.toLowerCase().includes(q) || KINDS[kind].hint.toLowerCase().includes(q);

  return (
    <div className="palette">
      <label className="palette-search">
        <LuSearch size={14} />
        <input value={query} placeholder="Search components..." onChange={(e) => setQuery(e.target.value)} />
      </label>
      {CATEGORIES.map((cat) => {
        const kinds = KIND_ORDER.filter((k) => KINDS[k].category === cat.id && match(k));
        if (kinds.length === 0) return null;
        const open = q ? true : !closed[cat.id];
        return (
          <div key={cat.id} className="palette-cat">
            <button className="palette-cat-title" onClick={() => setClosed({ ...closed, [cat.id]: open })}>
              {open ? <LuChevronDown size={13} /> : <LuChevronRight size={13} />}
              <span className="dot" style={{ background: cat.color }} />
              {cat.label}
            </button>
            {open && (
              <div className="palette-grid">
                {kinds.map((kind) => {
                  const meta = KINDS[kind];
                  const Icon = meta.icon;
                  return (
                    <button
                      key={kind}
                      className="palette-item"
                      title={meta.hint}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(DRAG_MIME, kind);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onClick={() => onAdd(kind)}
                      style={{ ["--c" as string]: meta.color }}
                    >
                      <span className="palette-icon"><Icon size={18} /></span>
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
