import type { BlockKind } from "../api";
import { DRAG_MIME, KIND_ORDER, KINDS } from "../kinds";

type Props = { onAdd: (kind: BlockKind) => void };

// Drag a component onto the canvas, or click it to drop it in the middle of the view.
export function Palette({ onAdd }: Props) {
  return (
    <div className="palette">
      {KIND_ORDER.map((kind) => {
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
          >
            <Icon size={20} color={meta.color} />
            <span>{meta.label}</span>
          </button>
        );
      })}
    </div>
  );
}
