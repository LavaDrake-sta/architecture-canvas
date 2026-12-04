import { useState } from "react";
import { LuPlus, LuTrash2 } from "react-icons/lu";
import type { ApiEdge, Block, BlockKind, BlockPatch, EdgePatch, Project, ProjectPatch } from "../api";
import { KIND_ORDER, KINDS } from "../kinds";

// Text fields keep a local draft and save when the field loses focus,
// so the server is not called on every keystroke.
function Field(props: {
  label: string;
  value: string;
  onSave: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const [v, setV] = useState(props.value);
  const save = () => {
    if (v !== props.value) props.onSave(v);
  };
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.multiline ? (
        <textarea value={v} rows={5} placeholder={props.placeholder} onChange={(e) => setV(e.target.value)} onBlur={save} />
      ) : (
        <input
          value={v}
          placeholder={props.placeholder}
          onChange={(e) => setV(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      )}
    </label>
  );
}

function OperationsEditor({ ops, onSave }: { ops: string[]; onSave: (ops: string[]) => void }) {
  const [list, setList] = useState(ops);
  const persist = (next: string[]) => {
    setList(next);
    onSave(next.map((o) => o.trim()).filter(Boolean));
  };
  return (
    <div className="field">
      <span>What this component does</span>
      {list.map((op, i) => (
        <div key={i} className="op-row">
          <input
            value={op}
            placeholder="e.g. store user profiles"
            onChange={(e) => setList(list.map((o, j) => (j === i ? e.target.value : o)))}
            onBlur={() => persist(list)}
            onKeyDown={(e) => {
              if (e.key === "Enter") persist([...list, ""]);
            }}
            autoFocus={op === "" && i === list.length - 1}
          />
          <button className="icon-btn" title="Remove" onClick={() => persist(list.filter((_, j) => j !== i))}>
            <LuTrash2 size={13} />
          </button>
        </div>
      ))}
      <button className="link-btn" onClick={() => setList([...list, ""])}>
        <LuPlus size={13} /> Add operation
      </button>
    </div>
  );
}

export function BlockProperties({ block, onSave, onDelete }: {
  block: Block;
  onSave: (patch: BlockPatch) => void;
  onDelete: () => void;
}) {
  const meta = KINDS[block.kind];
  const Icon = meta.icon;
  return (
    <div className="props">
      <div className="props-title">
        <Icon size={18} color={meta.color} /> {meta.label}
      </div>
      <Field label="Name" value={block.name} onSave={(name) => name.trim() && onSave({ name: name.trim() })} />
      <label className="field">
        <span>Type</span>
        <select value={block.kind} onChange={(e) => onSave({ kind: e.target.value as BlockKind })}>
          {KIND_ORDER.map((k) => (
            <option key={k} value={k}>{KINDS[k].label}</option>
          ))}
        </select>
      </label>
      <Field label="Technology" value={block.tech ?? ""} placeholder="e.g. PostgreSQL, FastAPI" onSave={(t) => onSave({ tech: t.trim() || null })} />
      <Field label="Description" value={block.description} multiline placeholder="What is this component and why is it here?" onSave={(description) => onSave({ description })} />
      <OperationsEditor ops={block.operations} onSave={(operations) => onSave({ operations })} />
      <button className="danger-btn" onClick={onDelete}>Delete block</button>
    </div>
  );
}

export function EdgeProperties({ edge, from, to, onSave, onDelete }: {
  edge: ApiEdge;
  from: string;
  to: string;
  onSave: (patch: EdgePatch) => void;
  onDelete: () => void;
}) {
  return (
    <div className="props">
      <div className="props-title">Connection</div>
      <p className="muted small">{from} → {to}</p>
      <Field label="Label" value={edge.label} placeholder="e.g. reads orders" onSave={(label) => onSave({ label })} />
      <Field label="Protocol" value={edge.protocol ?? ""} placeholder="REST, SQL, event..." onSave={(p) => onSave({ protocol: p.trim() || null })} />
      <Field label="Description" value={edge.description} multiline placeholder="What passes along this connection?" onSave={(description) => onSave({ description })} />
      <button className="danger-btn" onClick={onDelete}>Delete connection</button>
    </div>
  );
}

export function ProjectProperties({ project, onSave }: { project: Project; onSave: (patch: ProjectPatch) => void }) {
  return (
    <div className="props">
      <div className="props-title">Project</div>
      <Field label="Name" value={project.name} onSave={(name) => name.trim() && onSave({ name: name.trim() })} />
      <Field
        label="System description"
        value={project.description}
        multiline
        placeholder="Describe the whole system: who uses it, what it does, main flows..."
        onSave={(description) => onSave({ description })}
      />
      <Field label="Git repository" value={project.repo_url ?? ""} placeholder="https://github.com/..." onSave={(r) => onSave({ repo_url: r.trim() || null })} />
      <p className="muted small">
        {project.blocks.length} blocks · {project.edges.length} connections. Select a block or a connection to edit it.
      </p>
    </div>
  );
}
