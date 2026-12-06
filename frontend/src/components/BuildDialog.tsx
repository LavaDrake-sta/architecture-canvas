import { useEffect, useRef, useState } from "react";
import { LuBox, LuExternalLink, LuGitBranch, LuHammer, LuSquare } from "react-icons/lu";
import { api, type Focus, type Project, type Run, type RunSummary, type SandboxStatus } from "../api";

type Props = {
  project: Project;
  selectedBlockIds: string[];
  taskId?: string | null;
  onClose: () => void;
  onFinished: () => void; // reload the project (task branch, chat)
};

const FOCUS: { id: Focus; label: string }[] = [
  { id: "all", label: "Everything" },
  { id: "backend", label: "Backend only" },
  { id: "frontend", label: "Frontend only" },
  { id: "design", label: "Design / UI" },
  { id: "infra", label: "Infra (Docker, CI...)" },
  { id: "tests", label: "Tests" },
];

const STATUS: Record<string, string> = { queued: "Waiting", running: "Working", done: "Done", failed: "Failed", cancelled: "Cancelled" };

// "Build with Claude": choose what to build, start a run, follow Claude Code's log live.
export function BuildDialog({ project, selectedBlockIds, taskId = null, onClose, onFinished }: Props) {
  const [scope, setScope] = useState<"selected" | "task" | "all">(taskId ? "task" : selectedBlockIds.length ? "selected" : "all");
  const [task, setTask] = useState<string>(taskId ?? project.tasks.find((t) => !t.done)?.id ?? "");
  const [focus, setFocus] = useState<Focus>("all");
  const [instructions, setInstructions] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [history, setHistory] = useState<RunSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [box, setBox] = useState<SandboxStatus | null>(null);
  const [useBox, setUseBox] = useState(false);

  // Is the Docker sandbox available? Turn it on by default when it's ready and set as default.
  const checkBox = () =>
    api.runs.sandbox().then((s) => {
      setBox(s);
      setUseBox(s.ready && (s.default || localStorage.getItem("buildSandbox") === "on"));
    }).catch(() => setBox(null));
  useEffect(() => {
    checkBox();
  }, []);
  const logEnd = useRef<HTMLDivElement>(null);
  const active = run && (run.status === "queued" || run.status === "running");

  useEffect(() => {
    api.runs.list(project.id).then((list) => {
      setHistory(list);
      const live = list.find((r) => r.status === "queued" || r.status === "running");
      if (live) api.runs.get(project.id, live.id).then(setRun);
    }).catch(() => undefined);
  }, [project.id]);

  // Poll the run while Claude works.
  useEffect(() => {
    if (!run || !active) return;
    const t = setInterval(async () => {
      try {
        const r = await api.runs.get(project.id, run.id);
        setRun(r);
        if (r.status !== "queued" && r.status !== "running") {
          onFinished();
          api.runs.list(project.id).then(setHistory).catch(() => undefined);
        }
      } catch {
        /* keep polling */
      }
    }, 2000);
    return () => clearInterval(t);
  }, [run?.id, active, project.id, onFinished]);

  // Braces matter: scrollIntoView returns a Promise in new browsers, and an effect must not return one.
  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: "nearest" });
  }, [run?.log]);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      const r = await api.runs.start(project.id, {
        block_ids: scope === "selected" ? selectedBlockIds : [],
        task_id: scope === "task" ? task || null : null,
        focus,
        instructions,
        sandbox: useBox,
      });
      setRun(r);
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^\d+: /, "") : String(e));
    } finally {
      setStarting(false);
    }
  };

  const selectedNames = project.blocks.filter((b) => selectedBlockIds.includes(b.id));

  return (
    <div className="modal-back" onClick={active ? undefined : onClose}>
      <div className="modal build-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <LuHammer size={16} />
          <strong>Build with Claude</strong>
          {run && !active && <button className="btn" onClick={() => setRun(null)}>New run</button>}
          <button className="btn" onClick={onClose}>{active ? "Hide (keeps running)" : "Close"}</button>
        </div>

        {!run ? (
          <div className="ai-body">
            <p className="muted small" style={{ margin: 0 }}>
              Claude Code works on a new branch of this project's repo, then commits, pushes and opens a pull request.
              Your main branch isn't touched. It uses Claude Code with your Claude login.
            </p>
            <div className={`sandbox-box${useBox ? " on" : ""}`}>
              <label className="check">
                <input type="checkbox" checked={useBox} disabled={!box?.ready}
                  onChange={(e) => {
                    setUseBox(e.target.checked);
                    localStorage.setItem("buildSandbox", e.target.checked ? "on" : "off");
                  }} />
                <LuBox size={14} /> Run in a Docker sandbox
              </label>
              <div className="muted small">
                {!box
                  ? "Checking Docker..."
                  : box.ready
                    ? useBox
                      ? "Claude Code runs in a container that sees only this project's folder, so it may run any command there."
                      : "Off: Claude Code runs on this computer and may only use a short list of build and test commands."
                    : <>Not available: {box.problem} <button className="link-btn" onClick={checkBox}>Check again</button></>}
              </div>
            </div>
            <div className="field">
              <span>What to build</span>
              <label className="check">
                <input type="radio" checked={scope === "selected"} disabled={!selectedNames.length} onChange={() => setScope("selected")} />
                Selected blocks {selectedNames.length ? `(${selectedNames.map((b) => b.name).join(", ")})` : "(select blocks on the canvas first)"}
              </label>
              <label className="check">
                <input type="radio" checked={scope === "task"} disabled={!project.tasks.length} onChange={() => setScope("task")} />
                A task
                {scope === "task" && (
                  <select value={task} onChange={(e) => setTask(e.target.value)} style={{ marginLeft: 6, maxWidth: 320 }}>
                    {project.tasks.map((t) => <option key={t.id} value={t.id}>{t.done ? "✓ " : ""}{t.title}</option>)}
                  </select>
                )}
              </label>
              <label className="check">
                <input type="radio" checked={scope === "all"} onChange={() => setScope("all")} />
                The whole system (good for a first run on an empty repo)
              </label>
            </div>
            <label className="field">
              <span>Focus</span>
              <select value={focus} onChange={(e) => setFocus(e.target.value as Focus)}>
                {FOCUS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Extra instructions (optional)</span>
              <textarea rows={3} dir="auto" value={instructions} onChange={(e) => setInstructions(e.target.value)}
                placeholder="e.g. use SQLAlchemy 2, keep it simple, add pytest tests" />
            </label>
            {error && <div className="ai-error">{error}</div>}
            <button className="btn primary ai-go" onClick={start} disabled={starting || (scope === "task" && !task)}>
              <LuHammer size={14} /> {starting ? "Starting..." : "Start building"}
            </button>
            {history.length > 0 && (
              <div className="git-list">
                <div className="git-list-title">Recent runs</div>
                {history.map((h) => (
                  <button key={h.id} className="run-row" onClick={() => api.runs.get(project.id, h.id).then(setRun)}>
                    <span className={`run-dot ${h.status}`} /> {h.title}
                    <span className="muted small"> · {STATUS[h.status]} · {new Date(h.created_at).toLocaleString()}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="ai-body">
            <div className="run-head">
              <span className={`run-dot ${run.status}`} />
              <strong dir="auto">{run.title}</strong>
              <span className="muted small">{STATUS[run.status]}{active ? "..." : ""}</span>
              {run.sandbox && <span className="tag" title="Ran inside the Docker sandbox"><LuBox size={11} /> sandbox</span>}
              {active && (
                <button className="btn light" style={{ marginLeft: "auto" }} onClick={() => api.runs.cancel(project.id, run.id).then(setRun)}>
                  <LuSquare size={12} /> Cancel
                </button>
              )}
            </div>
            {run.branch && (
              <div className="muted small"><LuGitBranch size={12} /> {run.branch}{run.files_changed ? ` · ${run.files_changed} file(s) changed` : ""}{run.cost_usd ? ` · ≈$${run.cost_usd.toFixed(2)} usage (est.)` : ""}</div>
            )}
            {run.pr_url && (
              <a className="git-remote" href={run.pr_url} target="_blank" rel="noreferrer">
                {run.pr_url.includes("/pull/") ? "Open the pull request" : "Create the pull request on GitHub"} <LuExternalLink size={12} />
              </a>
            )}
            {run.report && <div className="run-report" dir="auto">{run.report}</div>}
            <div className="term">
              <div className="term-head">Claude Code</div>
              <div className="term-body tall">
                {(run.log || "Starting...").split("\n").map((l, i) => (
                  <div key={i} className={l.includes("✖") || l.includes("⚠") ? "term-bad" : ""} dir="auto">{l}</div>
                ))}
                <div ref={logEnd} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

