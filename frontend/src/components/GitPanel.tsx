import { useEffect, useRef, useState } from "react";
import {
  LuArrowDownToLine, LuArrowUpFromLine, LuBot, LuCode, LuExternalLink, LuFileText, LuFolderOpen,
  LuGitBranch, LuGithub, LuRefreshCw,
} from "react-icons/lu";
import { api, type GitStatus, type Project } from "../api";
import { buildDiagramSvg } from "../export/diagramSvg";
import { downloadFile, safeFileName } from "../export/print";

type Props = { project: Project; onLinked: () => void };

// The project's repo: create or link it, keep CLAUDE.md in sync with the diagram, pull/push,
// and an activity log that shows every git command like a terminal.
export function GitPanel({ project, onLinked }: Props) {
  const [st, setSt] = useState<GitStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"new" | "folder" | "clone">("new");
  const [name, setName] = useState("");
  const [github, setGithub] = useState(true);
  const [folder, setFolder] = useState("");
  const [cloneUrl, setCloneUrl] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const logEnd = useRef<HTMLDivElement>(null);

  const load = () =>
    api.git.status(project.id).then((s) => {
      setSt(s);
      setName((n) => n || s.suggested_name || "");
    }).catch((e) => setError(String(e)));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  // Braces matter: scrollIntoView returns a Promise in new browsers, and an effect must not return one.
  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: "nearest" });
  }, [st?.log.length]);

  const act = async (label: string, fn: () => Promise<GitStatus | unknown>, linked = false) => {
    setBusy(label);
    setError(null);
    try {
      const res = await fn();
      if (res && typeof res === "object" && "is_repo" in res) setSt(res as GitStatus);
      if (linked) onLinked();
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^\d+: /, "") : String(e));
      load(); // show the commands that ran before the failure
    } finally {
      setBusy(null);
    }
  };

  const claudeKit = async () => {
    const spec = await api.getSpec(project.id);
    const tasks = project.tasks.map((t) => `- [${t.done ? "x" : " "}] (${t.area}) ${t.title}`).join("\n") || "(no tasks yet)";
    const kit = `# ${project.name} - project context for Claude

Upload this file to a Claude Project (claude.ai -> Projects -> New project -> add to project knowledge),
then start chats about the project there. Regenerate it after changing the diagram.

${st?.web_url ? `Repository: ${st.web_url}\n\n` : ""}${spec}
## Tasks
${tasks}
`;
    downloadFile(`${safeFileName(project.name)} - Claude context.md`, kit, "text/markdown");
    window.open("https://claude.ai/projects", "_blank", "noopener");
  };

  if (!st) return <div className="props"><div className="props-title">Git</div><p className="muted small">Loading...</p></div>;

  const log = (
    <div className="term">
      <div className="term-head">Activity</div>
      <div className="term-body">
        {st.log.length === 0 && <div className="term-dim">Commands run by this panel appear here.</div>}
        {st.log.map((e, i) => (
          <div key={i} className="term-entry">
            <div><span className="term-dim">{e.at}</span> <span className={e.code === 0 ? "term-ok" : "term-bad"}>$</span> {e.cmd}</div>
            {e.out && <pre className={e.code === 0 ? "" : "term-bad"}>{e.out}</pre>}
          </div>
        ))}
        <div ref={logEnd} />
      </div>
    </div>
  );

  // ---------- no repo yet ----------
  if (!st.is_repo) {
    return (
      <div className="props">
        <div className="props-title"><LuGitBranch size={18} /> Git</div>
        <p className="muted small" style={{ margin: 0 }}>
          Give this project a folder and a repo. Claude (Code or Desktop) reads its CLAUDE.md, so it knows the architecture.
        </p>
        <div className="seg light">
          <button className={mode === "new" ? "active" : ""} onClick={() => setMode("new")}>New repo</button>
          <button className={mode === "folder" ? "active" : ""} onClick={() => setMode("folder")}>Existing folder</button>
          <button className={mode === "clone" ? "active" : ""} onClick={() => setMode("clone")}>Clone</button>
        </div>
        {mode === "new" && (
          <>
            <label className="field">
              <span>Repo name</span>
              <input value={name} onChange={(e) => setName(e.target.value.replace(/[^A-Za-z0-9._-]/g, "-"))} placeholder="my-system" />
              <span className="muted small">Folder: {st.workspace_dir}\{name || "…"}</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={github} onChange={(e) => setGithub(e.target.checked)} />
              Also create a private repo on GitHub {st.gh ? "(GitHub CLI)" : "(GITHUB_TOKEN)"}
            </label>
            <button className="btn primary block" disabled={!name || !!busy}
              onClick={() => act("init", () => api.git.init(project.id, { repo_name: name, create_github: github, private: true }), true)}>
              <LuGitBranch size={14} /> {busy ? "Creating..." : "Create project repo"}
            </button>
          </>
        )}
        {mode === "folder" && (
          <>
            <label className="field">
              <span>Folder on this computer</span>
              <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="C:\Users\you\Projects\my-system" />
            </label>
            <button className="btn primary block" disabled={!folder || !!busy}
              onClick={() => act("link", () => api.git.link(project.id, { folder }), true)}>
              <LuFolderOpen size={14} /> Link folder
            </button>
          </>
        )}
        {mode === "clone" && (
          <>
            <label className="field">
              <span>Repo URL</span>
              <input value={cloneUrl} onChange={(e) => setCloneUrl(e.target.value)} placeholder="https://github.com/you/my-system.git" />
            </label>
            <button className="btn primary block" disabled={!cloneUrl || !!busy}
              onClick={() => act("clone", () => api.git.link(project.id, { clone_url: cloneUrl }), true)}>
              <LuArrowDownToLine size={14} /> {busy ? "Cloning..." : "Clone"}
            </button>
          </>
        )}
        {error && <div className="ai-error">{error}</div>}
        {log}
      </div>
    );
  }

  // ---------- repo linked ----------
  const svg = () => (project.blocks.length ? buildDiagramSvg(project, { title: true }) : null);
  return (
    <div className="props">
      <div className="props-title">
        <LuGitBranch size={18} /> {st.branch ?? "Git"}
        <button className="icon-btn" title="Refresh" onClick={() => act("refresh", () => api.git.status(project.id))} style={{ marginLeft: "auto" }}>
          <LuRefreshCw size={14} />
        </button>
      </div>
      <div className="git-path" title={st.local_path ?? ""}>{st.local_path}</div>
      {st.web_url ? (
        <a className="git-remote" href={st.web_url} target="_blank" rel="noreferrer">
          <LuGithub size={14} /> {st.web_url.replace("https://github.com/", "")} <LuExternalLink size={12} />
        </a>
      ) : (
        <div className="git-noremote">
          <span className="muted small">Not on GitHub yet.</span>
          <button className="btn primary" disabled={!!busy}
            title={st.gh ? "Uses the GitHub CLI (your gh login)" : "Uses GITHUB_TOKEN. Installing the GitHub CLI (gh) works better."}
            onClick={() => act("github", () => api.git.createGithub(project.id, (st.local_path ?? project.name).split(/[\\/]/).pop()!.replace(/[^A-Za-z0-9._-]+/g, "-")), true)}>
            <LuGithub size={14} /> Create private repo on GitHub
          </button>
          {!st.gh && (
            <span className="muted small">
              Tip: install the GitHub CLI once (<code>winget install GitHub.cli</code>, then <code>gh auth login</code>) and this button uses your GitHub login.
            </span>
          )}
          <span className="muted small">Or create an empty repo on github.com yourself and paste its URL:</span>
          <div className="op-row">
            <input value={remoteUrl} onChange={(e) => setRemoteUrl(e.target.value)} placeholder="https://github.com/you/repo.git" />
            <button className="btn primary" disabled={!remoteUrl || !!busy} onClick={() => act("remote", () => api.git.setRemote(project.id, remoteUrl), true)}>
              Link
            </button>
          </div>
        </div>
      )}
      {(st.ahead > 0 || st.behind > 0) && (
        <div className="muted small">{st.ahead} to push · {st.behind} to pull</div>
      )}

      <div className="git-actions">
        <button className="btn light" disabled={!!busy} title="Write the diagram into CLAUDE.md and docs/, commit and push"
          onClick={() => act("sync", () => api.git.syncDocs(project.id, svg()))}>
          <LuFileText size={14} /> {busy === "sync" ? "Syncing..." : "Sync diagram → CLAUDE.md"}
        </button>
        <button className="btn light" disabled={!!busy || !st.remote_url} onClick={() => act("pull", () => api.git.pull(project.id))}>
          <LuArrowDownToLine size={14} /> Pull
        </button>
        <button className="btn light" disabled={!!busy || !st.remote_url} onClick={() => act("push", () => api.git.push(project.id))}>
          <LuArrowUpFromLine size={14} /> Push
        </button>
        <button className="btn light" disabled={!!busy} onClick={() => act("open", () => api.git.open(project.id, "folder"))}>
          <LuFolderOpen size={14} /> Folder
        </button>
        <button className="btn light" disabled={!!busy} onClick={() => act("code", () => api.git.open(project.id, "vscode"))}>
          <LuCode size={14} /> VS Code
        </button>
        <button className="btn light" disabled={!!busy} title="Download a context file for a claude.ai Project and open claude.ai"
          onClick={() => act("kit", claudeKit)}>
          <LuBot size={14} /> Claude Project kit
        </button>
      </div>
      {error && <div className="ai-error">{error}</div>}

      {st.changes.length > 0 && (
        <div className="git-list">
          <div className="git-list-title">Uncommitted changes ({st.changes.length})</div>
          {st.changes.slice(0, 12).map((c) => <code key={c}>{c}</code>)}
        </div>
      )}
      <div className="git-list">
        <div className="git-list-title">Recent commits</div>
        {st.commits.length === 0 && <span className="muted small">No commits yet.</span>}
        {st.commits.map((c) => (
          <div key={c.hash} className="git-commit">
            <code>{c.hash}</code> <span dir="auto">{c.message}</span>
            <div className="muted small">{c.author} · {c.when}</div>
          </div>
        ))}
      </div>
      {log}
    </div>
  );
}
