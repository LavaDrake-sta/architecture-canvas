import { describe, report } from "./debug";
export type BlockKind =
  | "frontend" | "mobile" | "desktop" | "user"
  | "gateway" | "load_balancer" | "cdn" | "firewall"
  | "backend" | "api" | "server" | "container" | "function" | "worker" | "scheduler"
  | "database" | "cache" | "storage" | "search" | "warehouse" | "vector_db"
  | "queue" | "event_bus" | "notification" | "webhook"
  | "llm" | "agent" | "mcp"
  | "auth" | "secrets"
  | "monitoring" | "logging" | "ci_cd"
  | "external" | "payment"
  | "group_docker" | "group_k8s" | "group_network" | "group_server" | "group";

export type EdgeKind = "request" | "event" | "data" | "stream" | "auth" | "deploy" | "depends";

export type Block = {
  id: string;
  kind: BlockKind;
  name: string;
  description: string;
  operations: string[];
  tech: string | null;
  x: number; // relative to the parent group when parent_id is set
  y: number;
  parent_id: string | null; // the group block this one sits inside
  instances: number; // how many copies run (e.g. 3 servers)
  width: number | null; // groups only
  height: number | null;
};

export type ApiEdge = {
  id: string;
  source_id: string;
  target_id: string;
  label: string;
  description: string;
  protocol: string | null;
  kind: EdgeKind;
};

export type Task = {
  id: string;
  title: string;
  area: TaskArea;
  done: boolean;
  block_id: string | null;
  branch: string | null;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  changes?: string[] | null; // diagram edits Claude made in this reply
  undoable?: boolean;
  undone?: boolean | null;
};

export type SpecDoc = { id: string; language: "he" | "en"; content: import("./export/specDoc").SpecContent; created_at: string };

export type GitLogEntry = { cmd: string; out: string; code: number; at: string; ms: number };
export type GitStatus = {
  local_path: string | null;
  exists: boolean;
  is_repo: boolean;
  branch: string | null;
  remote_url: string | null;
  web_url: string | null;
  ahead: number;
  behind: number;
  changes: string[];
  commits: { hash: string; message: string; author: string; when: string }[];
  gh: boolean;
  workspace_dir: string;
  suggested_name?: string;
  log: GitLogEntry[];
};

export type RunStatus = "queued" | "running" | "done" | "failed" | "cancelled";
export type Run = {
  id: string;
  status: RunStatus;
  title: string;
  branch: string | null;
  base_branch: string | null;
  log: string;
  report: string;
  pr_url: string | null;
  files_changed: number;
  cost_usd: number | null;
  task_id: string | null;
  sandbox?: boolean | null;
  created_at: string;
  finished_at: string | null;
};
export type SandboxStatus = {
  default: boolean; // CLAUDE_SANDBOX=docker in .env
  image: string;
  docker: boolean;
  image_ready: boolean;
  auth_ready: boolean;
  ready: boolean;
  problem: string;
};
export type RunSummary = Pick<Run, "id" | "status" | "title" | "branch" | "pr_url" | "created_at">;
export type Focus = "all" | "backend" | "frontend" | "design" | "infra" | "tests";

export type ProjectSummary = { id: string; name: string; description: string };

export type Project = ProjectSummary & {
  repo_url: string | null;
  local_path: string | null;
  default_model: string;
  blocks: Block[];
  edges: ApiEdge[];
  tasks: Task[];
};

export type TaskArea = "design" | "frontend" | "backend" | "infra" | "security";
export type TaskPatch = Partial<Pick<Task, "title" | "done" | "branch">> & { area?: TaskArea };

export type BlockPatch = Partial<Omit<Block, "id">>;
export type EdgePatch = Partial<Pick<ApiEdge, "label" | "description" | "protocol" | "kind">>;
export type ProjectPatch = Partial<Pick<Project, "name" | "description" | "repo_url" | "default_model">>;

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const where = `${init?.method ?? "GET"} ${path}`;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      headers: { "Content-Type": "application/json" },
      ...init,
    });
  } catch (err) {
    // The request never got an answer: the backend is down or restarting.
    const message = `Can't reach the server (${where}). Is "4. Backend: run" running?`;
    report({ kind: "network", where, message, detail: describe(err).detail });
    throw new Error(message);
  }
  if (!res.ok) {
    const text = await res.text();
    let detail = text;
    try {
      const body = JSON.parse(text);
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      /* not JSON */
    }
    // 4xx are answers we expect sometimes (not found, invalid input); 5xx and the Vite proxy's
    // 502/504 (backend down) are bugs or outages worth recording.
    if (res.status >= 500) report({ kind: "server", where, message: `${res.status}: ${detail.slice(0, 300)}`, detail: text });
    throw new Error(`${res.status}: ${detail}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const api = {
  listProjects: () => req<ProjectSummary[]>("/projects"),
  createProject: (name: string, description = "") => req<Project>("/projects", json("POST", { name, description })),
  getProject: (id: string) => req<Project>(`/projects/${id}`),
  updateProject: (id: string, patch: ProjectPatch) => req<Project>(`/projects/${id}`, json("PATCH", patch)),
  deleteProject: (id: string) => req<void>(`/projects/${id}`, { method: "DELETE" }),
  getSpec: async (id: string) => {
    const res = await fetch(`/api/projects/${id}/spec`);
    if (!res.ok) throw new Error(`${res.status}`);
    return res.text();
  },

  aiDraw: (id: string, mode: "replace" | "complete", instructions = "") =>
    req<{ project: Project; notes: string; added_blocks: number; added_edges: number }>(
      `/projects/${id}/ai/draw`,
      json("POST", { mode, instructions })
    ),

  listModels: () => req<{ id: string; name: string }[]>("/ai/models"),
  getChat: (id: string) => req<ChatMessage[]>(`/projects/${id}/chat`),
  sendChat: (id: string, content: string, allowEdits = true) =>
    req<ChatMessage[]>(`/projects/${id}/chat`, json("POST", { content, allow_edits: allowEdits })),
  undoChatEdits: (id: string, messageId: string) => req<Project>(`/projects/${id}/chat/${messageId}/undo`, { method: "POST" }),
  clearChat: (id: string) => req<void>(`/projects/${id}/chat`, { method: "DELETE" }),
  aiTasks: (id: string) => req<{ tasks: Task[]; notes: string }>(`/projects/${id}/ai/tasks`, { method: "POST" }),

  getSpecDoc: async (id: string, language: "he" | "en"): Promise<SpecDoc | null> => {
    try {
      return await req<SpecDoc>(`/projects/${id}/spec-doc?language=${language}`);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("404")) return null;
      throw err;
    }
  },
  createSpecDoc: (id: string, language: "he" | "en") =>
    req<SpecDoc>(`/projects/${id}/spec-doc`, json("POST", { language })),

  git: {
    status: (id: string) => req<GitStatus>(`/projects/${id}/git`),
    init: (id: string, body: { repo_name: string; folder?: string | null; create_github: boolean; private: boolean }) =>
      req<GitStatus>(`/projects/${id}/git/init`, json("POST", body)),
    link: (id: string, body: { folder?: string; clone_url?: string }) => req<GitStatus>(`/projects/${id}/git/link`, json("POST", body)),
    createGithub: (id: string, repo_name: string, priv = true) =>
      req<GitStatus>(`/projects/${id}/git/github`, json("POST", { repo_name, private: priv })),
    setRemote: (id: string, url: string) => req<GitStatus>(`/projects/${id}/git/remote`, json("POST", { clone_url: url })),
    syncDocs: (id: string, diagram_svg: string | null, push = true) =>
      req<GitStatus>(`/projects/${id}/git/sync-docs`, json("POST", { diagram_svg, push })),
    pull: (id: string) => req<GitStatus>(`/projects/${id}/git/pull`, { method: "POST" }),
    push: (id: string) => req<GitStatus>(`/projects/${id}/git/push`, { method: "POST" }),
    open: (id: string, target: "folder" | "vscode") => req<{ ok: boolean }>(`/projects/${id}/git/open?target=${target}`, { method: "POST" }),
  },

  runs: {
    list: (pid: string) => req<RunSummary[]>(`/projects/${pid}/runs`),
    sandbox: () => req<SandboxStatus>("/sandbox"),
    start: (pid: string, body: { block_ids: string[]; task_id: string | null; focus: Focus; instructions: string; sandbox: boolean }) =>
      req<Run>(`/projects/${pid}/runs`, json("POST", body)),
    get: (pid: string, rid: string) => req<Run>(`/projects/${pid}/runs/${rid}`),
    cancel: (pid: string, rid: string) => req<Run>(`/projects/${pid}/runs/${rid}/cancel`, { method: "POST" }),
  },

  addBlock: (pid: string, b: BlockPatch & { kind: BlockKind; name: string }) =>
    req<Block>(`/projects/${pid}/blocks`, json("POST", b)),
  updateBlock: (pid: string, bid: string, patch: BlockPatch) =>
    req<Block>(`/projects/${pid}/blocks/${bid}`, json("PATCH", patch)),
  deleteBlock: (pid: string, bid: string) => req<void>(`/projects/${pid}/blocks/${bid}`, { method: "DELETE" }),

  addEdge: (pid: string, source_id: string, target_id: string) =>
    req<ApiEdge>(`/projects/${pid}/edges`, json("POST", { source_id, target_id })),
  updateEdge: (pid: string, eid: string, patch: EdgePatch) =>
    req<ApiEdge>(`/projects/${pid}/edges/${eid}`, json("PATCH", patch)),
  addTask: (pid: string, title: string, area: TaskArea, block_id: string | null) =>
    req<Task>(`/projects/${pid}/tasks`, json("POST", { title, area, block_id })),
  updateTask: (pid: string, tid: string, patch: TaskPatch) =>
    req<Task>(`/projects/${pid}/tasks/${tid}`, json("PATCH", patch)),
  deleteTask: (pid: string, tid: string) => req<void>(`/projects/${pid}/tasks/${tid}`, { method: "DELETE" }),

  deleteEdge: (pid: string, eid: string) => req<void>(`/projects/${pid}/edges/${eid}`, { method: "DELETE" }),
};
