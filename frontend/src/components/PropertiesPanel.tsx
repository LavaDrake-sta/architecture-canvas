import { useState } from "react";
import { LuPlus, LuTrash2 } from "react-icons/lu";
import type { ApiEdge, Block, BlockKind, BlockPatch, EdgeKind, EdgePatch, Project, ProjectPatch } from "../api";
import { CATEGORIES, EDGE_KINDS, isGroup, KIND_ORDER, KINDS, PROTOCOLS } from "../kinds";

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

function KindSelect({ value, onChange }: { value: BlockKind; onChange: (k: BlockKind) => void }) {
  const groupOf = isGroup(value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as BlockKind)}>
      {CATEGORIES.filter((c) => (c.id === "groups") === groupOf).map((c) => (
        <optgroup key={c.id} label={c.label}>
          {KIND_ORDER.filter((k) => KINDS[k].category === c.id).map((k) => (
            <option key={k} value={k}>{KINDS[k].label}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function BlockProperties({ block, groups, onSave, onSetParent, onDelete }: {
  block: Block;
  groups: Block[]; // groups this block may be placed in
  onSave: (patch: BlockPatch) => void;
  onSetParent: (parentId: string | null) => void;
  onDelete: () => void;
}) {
  const meta = KINDS[block.kind];
  const Icon = meta.icon;
  const group = isGroup(block.kind);
  return (
    <div className="props">
      <div className="props-title">
        <Icon size={18} color={meta.color} /> {meta.label}
      </div>
      <p className="muted small" style={{ margin: 0 }}>{meta.hint}</p>
      <Field label="Name" value={block.name} onSave={(name) => name.trim() && onSave({ name: name.trim() })} />
      <label className="field">
        <span>Type</span>
        <KindSelect value={block.kind} onChange={(kind) => onSave({ kind })} />
      </label>
      <Field label="Technology" value={block.tech ?? ""} placeholder="e.g. PostgreSQL, FastAPI, Docker" onSave={(t) => onSave({ tech: t.trim() || null })} />
      <div className="field-row">
        <label className="field">
          <span>{group ? "Copies of this box" : "Instances"}</span>
          <input
            type="number"
            min={1}
            max={1000}
            defaultValue={block.instances}
            onBlur={(e) => {
              const n = Math.max(1, Math.min(1000, Math.round(Number(e.target.value) || 1)));
              if (n !== block.instances) onSave({ instances: n });
            }}
          />
        </label>
        <label className="field">
          <span>Inside</span>
          <select value={block.parent_id ?? ""} onChange={(e) => onSetParent(e.target.value || null)}>
            <option value="">Nothing (top level)</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{KINDS[g.kind].label}: {g.name}</option>
            ))}
          </select>
        </label>
      </div>
      <Field
        label="Description"
        value={block.description}
        multiline
        placeholder={group ? "What runs in here and why?" : "What is this component and why is it here?"}
        onSave={(description) => onSave({ description })}
      />
      {!group && <OperationsEditor ops={block.operations} onSave={(operations) => onSave({ operations })} />}
      {group && <p className="muted small">Drag blocks into this box to put them inside it. Drag the corners to resize.</p>}
      <button className="danger-btn" onClick={onDelete}>Delete {group ? "box (keeps what's inside)" : "block"}</button>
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
  const kind = EDGE_KINDS[edge.kind] ?? EDGE_KINDS.request;
  return (
    <div className="props">
      <div className="props-title">Connection</div>
      <p className="edge-ends"><bdi>{from}</bdi> <span>→</span> <bdi>{to}</bdi></p>
      <label className="field">
        <span>Type of connection</span>
        <select value={edge.kind} onChange={(e) => onSave({ kind: e.target.value as EdgeKind })}>
          {(Object.keys(EDGE_KINDS) as EdgeKind[]).map((k) => (
            <option key={k} value={k}>{EDGE_KINDS[k].label}</option>
          ))}
        </select>
        <span className="muted small">{kind.hint}</span>
      </label>
      <Field
        label="Role of this connection (shown on the line)"
        value={edge.label}
        placeholder="e.g. sends new orders, checks the token"
        onSave={(label) => onSave({ label: label.trim() })}
      />
      <label className="field">
        <span>Protocol</span>
        <input
          list="protocols"
          defaultValue={edge.protocol ?? ""}
          placeholder="REST, SQL, Kafka..."
          onBlur={(e) => {
            const v = e.target.value.trim() || null;
            if (v !== edge.protocol) onSave({ protocol: v });
          }}
        />
        <datalist id="protocols">
          {PROTOCOLS.map((p) => <option key={p} value={p} />)}
        </datalist>
      </label>
      <Field
        label="Details"
        value={edge.description}
        multiline
        placeholder="What passes along this connection? When? What if it fails?"
        onSave={(description) => onSave({ description })}
      />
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
