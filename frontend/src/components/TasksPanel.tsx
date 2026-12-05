import { useState } from "react";
import { LuGitBranch, LuHammer, LuPlus, LuSparkles, LuTrash2 } from "react-icons/lu";
import type { Block, Task, TaskArea } from "../api";

const AREAS: TaskArea[] = ["design", "frontend", "backend", "infra", "security"];

type Props = {
  tasks: Task[];
  blocks: Block[];
  focusBlockId: string | null; // pre-selects the block when one is selected on the canvas
  onAdd: (title: string, area: TaskArea, blockId: string | null) => Promise<void>;
  onToggle: (task: Task) => void;
  onDelete: (task: Task) => void;
  onShowBlock: (id: string) => void;
  onSuggest: () => Promise<string>; // Claude adds tasks; resolves to its notes
  onBuild: (task: Task) => void; // Claude Code builds this task on a branch
};

// The project's to-do list: open tasks first, check them off when done.
export function TasksPanel({ tasks, blocks, focusBlockId, onAdd, onToggle, onDelete, onShowBlock, onSuggest, onBuild }: Props) {
  const [suggesting, setSuggesting] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [area, setArea] = useState<TaskArea>("backend");
  const [blockId, setBlockId] = useState<string>(focusBlockId ?? "");
  const [filter, setFilter] = useState<"open" | "all">("open");

  const blockName = (id: string | null) => blocks.find((b) => b.id === id)?.name;
  const done = tasks.filter((t) => t.done).length;
  const shown = [...tasks]
    .filter((t) => filter === "all" || !t.done)
    .sort((a, b) => Number(a.done) - Number(b.done));

  const add = async () => {
    if (!title.trim()) return;
    await onAdd(title.trim(), area, blockId || null);
    setTitle("");
  };

  return (
    <div className="props">
      <div className="props-title">
        Tasks <span className="muted small">{done}/{tasks.length} done</span>
      </div>
      {tasks.length > 0 && (
        <div className="progress"><div style={{ width: `${(done / tasks.length) * 100}%` }} /></div>
      )}

      <button
        className="suggest-btn"
        disabled={suggesting || blocks.length === 0}
        title={blocks.length ? "Claude reads the diagram and adds an ordered task list" : "Add some blocks first"}
        onClick={async () => {
          setSuggesting(true);
          try {
            setAiNote(await onSuggest());
          } catch (err) {
            setAiNote(err instanceof Error ? err.message : String(err));
          } finally {
            setSuggesting(false);
          }
        }}
      >
        <LuSparkles size={14} /> {suggesting ? "Claude is planning..." : "Suggest tasks with AI"}
      </button>
      {aiNote && <p className="muted small" dir="auto">{aiNote}</p>}

      <div className="task-add">
        <input
          value={title}
          placeholder="New task..."
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <div className="task-add-row">
          <select value={area} onChange={(e) => setArea(e.target.value as TaskArea)}>
            {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select value={blockId} onChange={(e) => setBlockId(e.target.value)}>
            <option value="">No block</option>
            {blocks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button className="icon-btn add" title="Add task" onClick={add}><LuPlus size={16} /></button>
        </div>
      </div>

      <div className="task-filter">
        <button className={filter === "open" ? "active" : ""} onClick={() => setFilter("open")}>Open</button>
        <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All</button>
      </div>

      {shown.length === 0 && <p className="muted small">{tasks.length ? "All done." : "No tasks yet."}</p>}
      {shown.map((t) => (
        <div key={t.id} className={`task${t.done ? " done" : ""}`}>
          <input type="checkbox" checked={t.done} onChange={() => onToggle(t)} />
          <div className="task-main">
            <div className="task-title">{t.title}</div>
            <div className="task-meta">
              <span className={`tag tag-${t.area}`}>{t.area}</span>
              {t.branch && <span className="tag" title={t.branch}><LuGitBranch size={10} /> branch</span>}
              {t.block_id && blockName(t.block_id) && (
                <button className="link-btn" onClick={() => onShowBlock(t.block_id!)}>{blockName(t.block_id)}</button>
              )}
            </div>
          </div>
          {!t.done && (
            <button className="icon-btn build-btn" title="Build this task with Claude" onClick={() => onBuild(t)}><LuHammer size={13} /></button>
          )}
          <button className="icon-btn" title="Delete task" onClick={() => onDelete(t)}><LuTrash2 size={13} /></button>
        </div>
      ))}
    </div>
  );
}
