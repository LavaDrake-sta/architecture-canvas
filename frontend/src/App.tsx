import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  Background, ConnectionMode, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider,
  useEdgesState, useNodesState, useReactFlow, type Connection, type Edge,
} from "@xyflow/react";
import { LuCpu, LuFileText, LuHammer, LuPlus, LuSparkles, LuTerminal } from "react-icons/lu";
import { api, type ApiEdge, type Block, type BlockKind, type BlockPatch, type Project, type ProjectSummary, type Task } from "./api";
import { AiDrawDialog } from "./components/AiDrawDialog";
import { BlockNode, GroupNode, type BlockNodeData, type BlockNodeType } from "./components/BlockNode";
import { LayersPanel } from "./components/LayersPanel";
import { Palette } from "./components/Palette";
import { TasksPanel } from "./components/TasksPanel";
import { ChatPanel } from "./components/ChatPanel";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { GitPanel } from "./components/GitPanel";
import { BuildDialog } from "./components/BuildDialog";
import { TerminalPanel } from "./components/TerminalPanel";
import { ExportMenu } from "./components/ExportMenu";
import { SpecDialog } from "./components/SpecDialog";
import { BlockProperties, EdgeProperties, ProjectProperties } from "./components/PropertiesPanel";
import { DRAG_MIME, EDGE_KINDS, isGroup, KINDS } from "./kinds";

type FlowEdge = Edge<{ edge: ApiEdge }>;

// Defined outside the component so React Flow doesn't re-mount nodes on every render.
const nodeTypes = { block: BlockNode, group: GroupNode };

type Resized = NonNullable<BlockNodeData["onResized"]>;
const GROUP_W = 420;
const GROUP_H = 280;

const toNode = (b: Block, onResized: Resized): BlockNodeType => {
  const group = isGroup(b.kind);
  return {
    id: b.id,
    type: group ? "group" : "block",
    position: { x: b.x, y: b.y },
    parentId: b.parent_id ?? undefined,
    ...(group ? { width: b.width ?? GROUP_W, height: b.height ?? GROUP_H } : {}),
    data: { block: b, onResized },
  };
};

// React Flow needs every group listed before the blocks inside it.
function sortNodes(nodes: BlockNodeType[]): BlockNodeType[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = (n: BlockNodeType, seen = 0): number => {
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    return parent && seen < 20 ? 1 + depth(parent, seen + 1) : 0;
  };
  return [...nodes]
    .map((n) => (n.parentId && !byId.has(n.parentId) ? { ...n, parentId: undefined } : n))
    .sort((a, b) => depth(a) - depth(b) || Number(b.type === "group") - Number(a.type === "group"));
}

const toEdge = (e: ApiEdge): FlowEdge => {
  const k = EDGE_KINDS[e.kind] ?? EDGE_KINDS.request;
  const label = e.label || (e.kind !== "request" ? k.label : "") || e.protocol || undefined;
  return {
    id: e.id,
    source: e.source_id,
    target: e.target_id,
    label,
    animated: !!k.animated,
    interactionWidth: 24, // easier to click
    style: { stroke: k.color, strokeWidth: k.width ?? 1.8, strokeDasharray: k.dashed ? "6 4" : undefined },
    labelStyle: { fill: "#374151", fontSize: 12, fontWeight: 500 },
    labelBgStyle: { fill: "#ffffff" },
    labelBgPadding: [6, 3],
    labelBgBorderRadius: 6,
    markerEnd: { type: MarkerType.ArrowClosed, color: k.color },
    data: { edge: e },
  };
};

type Box = { x: number; y: number; w: number; h: number };

// Position on the whole canvas (child positions are stored relative to their group).
function absBox(id: string, byId: Map<string, BlockNodeType>): Box | null {
  const n = byId.get(id);
  if (!n) return null;
  let x = n.position.x;
  let y = n.position.y;
  let p = n.parentId ? byId.get(n.parentId) : undefined;
  for (let i = 0; p && i < 20; i++) {
    x += p.position.x;
    y += p.position.y;
    p = p.parentId ? byId.get(p.parentId) : undefined;
  }
  return { x, y, w: n.measured?.width ?? n.width ?? 200, h: n.measured?.height ?? n.height ?? 70 };
}

// Connect each edge at the sides that face each other, so lines run straight between blocks.
function routeEdges(edges: FlowEdge[], nodes: BlockNodeType[]): FlowEdge[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return edges.map((e) => {
    const a = absBox(e.source, byId);
    const b = absBox(e.target, byId);
    if (!a || !b) return e;
    const dx = b.x + b.w / 2 - (a.x + a.w / 2);
    const dy = b.y + b.h / 2 - (a.y + a.h / 2);
    const vertical = Math.abs(dy) > Math.abs(dx) * 0.6;
    const sourceHandle = vertical ? (dy > 0 ? "b" : "t") : dx > 0 ? "r" : "l";
    const targetHandle = vertical ? (dy > 0 ? "t" : "b") : dx > 0 ? "l" : "r";
    return e.sourceHandle === sourceHandle && e.targetHandle === targetHandle ? e : { ...e, sourceHandle, targetHandle };
  });
}

// The smallest group box that contains point (x, y), skipping `exclude` and its own children.
function groupAt(x: number, y: number, nodes: BlockNodeType[], exclude?: string): BlockNodeType | undefined {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const isInside = (id: string | undefined, ancestor: string): boolean => {
    for (let i = 0; id && i < 20; i++) {
      if (id === ancestor) return true;
      id = byId.get(id)?.parentId;
    }
    return false;
  };
  let best: BlockNodeType | undefined;
  let bestArea = Infinity;
  for (const n of nodes) {
    if (n.type !== "group" || n.id === exclude || (exclude && isInside(n.id, exclude))) continue;
    const b = absBox(n.id, byId)!;
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h && b.w * b.h < bestArea) {
      best = n;
      bestArea = b.w * b.h;
    }
  }
  return best;
}

function uniqueName(kind: BlockKind, blocks: Block[]): string {
  const taken = new Set(blocks.map((b) => b.name));
  let n = blocks.filter((b) => b.kind === kind).length + 1;
  while (taken.has(`${kind}-${n}`)) n++;
  return `${kind}-${n}`;
}

function Editor() {
  const flow = useReactFlow();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<BlockNodeType>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>([]);
  const [spec, setSpec] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [specOpen, setSpecOpen] = useState(false);
  const [build, setBuild] = useState<{ taskId: string | null } | null>(null);
  const [termOpen, setTermOpen] = useState(false);
  const [fitPending, setFitPending] = useState(false);
  const [panel, setPanel] = useState<"props" | "tasks" | "chat" | "git">("props");
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const nodesRef = useRef<BlockNodeType[]>([]);
  nodesRef.current = nodes;
  // Stable callback handed to group nodes; the real work is set further down.
  const resizedRef = useRef<Resized>(() => undefined);
  const onResized = useCallback<Resized>((id, box) => resizedRef.current(id, box), []);
  const canvasRef = useRef<HTMLDivElement>(null);

  const pid = project?.id;
  const routedEdges = useMemo(() => routeEdges(edges, nodes), [edges, nodes]);
  const selectedNode = nodes.find((n) => n.selected);
  const selectedEdge = edges.find((e) => e.selected);

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  // Show a project on the canvas and zoom to fit it (never closer than 100%).
  const show = useCallback((p: Project) => {
    setProject(p);
    setNodes(sortNodes(p.blocks.map((b) => toNode(b, onResized))));
    setEdges(p.edges.map(toEdge));
    setFitPending(true);
  }, [setNodes, setEdges, onResized]);

  // Reload the diagram after someone else changed it (Claude in the chat), keeping the current view.
  const refresh = useCallback(async (fresh?: Project) => {
    if (!pid) return;
    try {
      const p = fresh ?? (await api.getProject(pid));
      setProject(p);
      setNodes(sortNodes(p.blocks.map((b) => toNode(b, onResized))));
      setEdges(p.edges.map(toEdge));
    } catch (err) {
      fail(err);
    }
  }, [pid, setNodes, setEdges, onResized]);

  // Fit the view once React Flow has measured every node of a freshly loaded project.
  useEffect(() => {
    if (!fitPending) return;
    if (nodes.length === 0) {
      setFitPending(false);
      return;
    }
    if (nodes.every((n) => n.measured?.width)) {
      setFitPending(false);
      requestAnimationFrame(() => flow.fitView({ maxZoom: 1, padding: 0.2, duration: 200 }));
    }
  }, [fitPending, nodes, flow]);

  const open = useCallback(async (id: string) => {
    try {
      show(await api.getProject(id));
      localStorage.setItem("lastProject", id);
    } catch (err) {
      fail(err);
    }
  }, [show]);

  // StrictMode runs effects twice in development; load (and maybe create) only once.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        let list = await api.listProjects();
        if (list.length === 0) {
          await api.createProject("My first system", "");
          list = await api.listProjects();
        }
        setProjects(list);
        api.listModels().then(setModels).catch(() => undefined);
        const last = localStorage.getItem("lastProject");
        await open(list.some((p) => p.id === last) ? last! : list[0].id);
      } catch (err) {
        fail(err);
      }
    })();
  }, [open]);

  // ---- local state helpers: keep project, nodes and edges in step ----
  const putBlock = (b: Block) => {
    setProject((p) => p && { ...p, blocks: p.blocks.some((x) => x.id === b.id) ? p.blocks.map((x) => (x.id === b.id ? b : x)) : [...p.blocks, b] });
    setNodes((ns) => {
      const fresh = toNode(b, onResized);
      const old = ns.find((n) => n.id === b.id);
      const next = old ? ns.map((n) => (n.id === b.id ? { ...fresh, selected: n.selected, measured: n.measured } : n)) : [...ns, fresh];
      return sortNodes(next);
    });
  };
  const dropBlocks = (ids: string[]) => {
    const gone = new Set(ids);
    setProject((p) => p && {
      ...p,
      blocks: p.blocks.filter((b) => !gone.has(b.id)),
      edges: p.edges.filter((e) => !gone.has(e.source_id) && !gone.has(e.target_id)),
    });
    setNodes((ns) => ns.filter((n) => !gone.has(n.id)));
    setEdges((es) => es.filter((e) => !gone.has(e.source) && !gone.has(e.target)));
  };
  const putEdge = (e: ApiEdge) => {
    setProject((p) => p && { ...p, edges: p.edges.some((x) => x.id === e.id) ? p.edges.map((x) => (x.id === e.id ? e : x)) : [...p.edges, e] });
    setEdges((es) => (es.some((x) => x.id === e.id)
      ? es.map((x) => (x.id === e.id ? { ...toEdge(e), selected: x.selected } : x))
      : [...es, toEdge(e)]));
  };
  const dropEdges = (ids: string[]) => {
    const gone = new Set(ids);
    setProject((p) => p && { ...p, edges: p.edges.filter((e) => !gone.has(e.id)) });
    setEdges((es) => es.filter((e) => !gone.has(e.id)));
  };

  // After a Claude run: tasks may have a branch now (chat reloads itself when opened).
  const reloadTasks = useCallback(async () => {
    if (!pid) return;
    const p = await api.getProject(pid).catch(() => null);
    if (p) setProject((cur) => cur && { ...cur, tasks: p.tasks });
  }, [pid]);

  const putTask = (t: Task) =>
    setProject((p) => p && { ...p, tasks: p.tasks.some((x) => x.id === t.id) ? p.tasks.map((x) => (x.id === t.id ? t : x)) : [...p.tasks, t] });

  // ---- actions ----
  const addBlock = async (kind: BlockKind, at?: { x: number; y: number }, parentId?: string) => {
    if (!project) return;
    let pos = at;
    if (!pos) {
      // Middle of the visible canvas, then a 4 x 3 grid of slots so new blocks don't stack.
      const r = canvasRef.current?.getBoundingClientRect();
      const center = flow.screenToFlowPosition({
        x: r ? r.left + r.width / 2 : window.innerWidth / 2,
        y: r ? r.top + r.height / 2 : window.innerHeight / 2,
      });
      const n = project.blocks.length % 12;
      pos = {
        x: center.x - 95 + ((n % 4) - 1.5) * 220,
        y: center.y - 40 + (Math.floor(n / 4) - 1) * 130,
      };
    }
    try {
      const group = isGroup(kind);
      const b = await api.addBlock(project.id, {
        kind,
        name: uniqueName(kind, project.blocks),
        x: pos.x,
        y: pos.y,
        parent_id: parentId ?? null,
        ...(group ? { width: GROUP_W, height: GROUP_H } : {}),
      });
      putBlock(b);
      selectBlock(b.id);
    } catch (err) {
      fail(err);
    }
  };

  const saveBlock = async (id: string, patch: BlockPatch) => {
    if (!pid) return;
    try {
      putBlock(await api.updateBlock(pid, id, patch));
    } catch (err) {
      fail(err);
    }
  };

  const deleteBlocks = async (ids: string[]) => {
    if (!pid || ids.length === 0) return;
    const gone = new Set(ids);
    const byId = new Map(nodesRef.current.map((n) => [n.id, n]));
    // Blocks inside a deleted box stay where they are on screen and move up to the
    // nearest box that is not being deleted (or to the top level).
    for (const n of nodesRef.current) {
      if (n.parentId && gone.has(n.parentId) && !gone.has(n.id)) {
        const abs = absBox(n.id, byId)!;
        let up = byId.get(n.parentId)?.parentId;
        while (up && gone.has(up)) up = byId.get(up)?.parentId;
        const base = up ? absBox(up, byId)! : { x: 0, y: 0 };
        const pos = { x: abs.x - base.x, y: abs.y - base.y };
        setNodes((ns) => sortNodes(ns.map((x) => (x.id === n.id ? { ...x, parentId: up, position: pos } : x))));
        saveBlock(n.id, { parent_id: up ?? null, ...pos });
      }
    }
    dropBlocks(ids);
    // The database removes the block's connections with it.
    await Promise.all(ids.map((id) => api.deleteBlock(pid, id).catch(fail)));
  };

  const deleteEdges = async (ids: string[]) => {
    if (!pid || ids.length === 0) return;
    dropEdges(ids);
    // An edge may already be gone with its block: ignore 404s here.
    await Promise.all(ids.map((id) => api.deleteEdge(pid, id).catch(() => undefined)));
  };

  // Put a block inside a group (or take it out), keeping it where it is on screen when possible.
  const setParent = async (id: string, parentId: string | null) => {
    const ns = nodesRef.current;
    const byId = new Map(ns.map((n) => [n.id, n]));
    const me = absBox(id, byId);
    if (!me) return;
    let pos = { x: me.x, y: me.y };
    if (parentId) {
      const g = absBox(parentId, byId)!;
      pos = { x: me.x - g.x, y: me.y - g.y };
      if (pos.x < 0 || pos.y < 30 || pos.x + me.w > g.w || pos.y + me.h > g.h) {
        // Not over the box: put it in the top-left corner inside the box.
        const inside = ns.filter((n) => n.parentId === parentId && n.id !== id).length;
        pos = { x: 20 + (inside % 3) * 30, y: 44 + (inside % 3) * 30 };
      }
    }
    setNodes((list) => sortNodes(list.map((n) => (n.id === id ? { ...n, parentId: parentId ?? undefined, position: pos } : n))));
    await saveBlock(id, { parent_id: parentId, x: pos.x, y: pos.y });
  };

  // After a drag: save the new position, and move the block into (or out of) the box it was dropped on.
  const onDragStop = (dragged: BlockNodeType[]) => {
    const ns = nodesRef.current;
    const byId = new Map(ns.map((n) => [n.id, n]));
    const movedIds = new Set(dragged.map((d) => d.id));
    for (const d of dragged) {
      // When a group is dragged with its children selected, only the group decides.
      if (d.parentId && movedIds.has(d.parentId)) continue;
      const box = absBox(d.id, byId);
      if (!box) continue;
      const target = groupAt(box.x + box.w / 2, box.y + box.h / 2, ns, d.id);
      const current = byId.get(d.id)?.parentId;
      if ((target?.id ?? undefined) !== current) {
        setParent(d.id, target?.id ?? null);
      } else {
        const n = byId.get(d.id)!;
        saveBlock(d.id, { x: n.position.x, y: n.position.y });
      }
    }
  };

  resizedRef.current = (id, box) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, width: box.width, height: box.height, position: { x: box.x, y: box.y } } : n)));
    saveBlock(id, { x: box.x, y: box.y, width: box.width, height: box.height });
  };

  const selectBlock = (id: string) => {
    setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === id })));
    setEdges((es) => es.map((e) => ({ ...e, selected: false })));
  };

  const focusBlock = (id: string) => {
    selectBlock(id);
    flow.fitView({ nodes: [{ id }], duration: 300, maxZoom: 1.2 });
  };

  const onConnect = async (c: Connection) => {
    if (!pid || c.source === c.target) return;
    if (edges.some((e) => e.source === c.source && e.target === c.target)) return;
    try {
      const e = await api.addEdge(pid, c.source, c.target);
      putEdge(e);
      setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
      setEdges((es) => es.map((x) => ({ ...x, selected: x.id === e.id })));
      setPanel("props");
    } catch (err) {
      fail(err);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const kind = e.dataTransfer.getData(DRAG_MIME) as BlockKind;
    if (!kind || !(kind in KINDS)) return;
    const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const group = groupAt(at.x, at.y, nodesRef.current);
    if (group) {
      const g = absBox(group.id, new Map(nodesRef.current.map((n) => [n.id, n])))!;
      addBlock(kind, { x: at.x - g.x - 20, y: at.y - g.y - 20 }, group.id);
    } else {
      addBlock(kind, { x: at.x - 20, y: at.y - 20 });
    }
  };

  const newProject = async () => {
    const name = window.prompt("Project name");
    if (!name?.trim()) return;
    try {
      const p = await api.createProject(name.trim());
      setProjects(await api.listProjects());
      await open(p.id);
    } catch (err) {
      fail(err);
    }
  };

  const showSpec = async () => {
    if (!pid) return;
    try {
      setSpec(await api.getSpec(pid));
    } catch (err) {
      fail(err);
    }
  };

  if (!project) {
    return <div className="loading">{error ? `Can't reach the backend: ${error}` : "Loading..."}</div>;
  }

  const blockName = (id: string) => project.blocks.find((b) => b.id === id)?.name ?? "?";
  const selBlock = selectedNode?.data.block;
  const selEdge = selectedEdge?.data?.edge;

  return (
    <div className="app">
      <header className="topbar">
        <strong className="brand">Architecture Canvas</strong>
        <select value={project.id} onChange={(e) => open(e.target.value)}>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <button className="btn" onClick={newProject}><LuPlus size={14} /> New project</button>
        <div className="spacer" />
        <label className="model-pick" title="Which Claude model this project uses for AI Draw, chat and documents">
          <LuCpu size={14} />
          <select
            value={project.default_model}
            onChange={async (e) => {
              const default_model = e.target.value;
              setProject((p) => p && { ...p, default_model });
              await api.updateProject(project.id, { default_model }).catch(fail);
            }}
          >
            {!models.some((m) => m.id === project.default_model) && <option value={project.default_model}>{project.default_model}</option>}
            {models.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </label>
        <button className={`btn${termOpen ? " active" : ""}`} onClick={() => setTermOpen(!termOpen)} title="A terminal in this project's folder">
          <LuTerminal size={14} /> Terminal
        </button>
        <button className="btn" onClick={showSpec} title="See the prompt Claude will get"><LuFileText size={14} /> Prompt</button>
        <ExportMenu project={project} onSpec={() => setSpecOpen(true)} />
        <button className="btn primary" onClick={() => setAiOpen(true)} title="Let Claude draw or complete the diagram"><LuSparkles size={14} /> AI Draw</button>
        <button className="btn build" onClick={() => setBuild({ taskId: null })} title="Claude Code builds the selected blocks, a task or the whole system on a new branch">
          <LuHammer size={14} /> Build
        </button>
      </header>

      <aside className="left">
        <h4>Components</h4>
        <Palette onAdd={(k) => addBlock(k)} />
        <h4>Blocks</h4>
        <LayersPanel
          blocks={project.blocks}
          selectedId={selBlock?.id ?? null}
          onSelect={focusBlock}
          onRename={(id, name) => saveBlock(id, { name })}
          onDelete={(id) => deleteBlocks([id])}
        />
      </aside>

      <main ref={canvasRef} className="canvas" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }} onDrop={onDrop}>
        <ReactFlow
          nodes={nodes}
          edges={routedEdges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeDragStop={(_, __, dragged) => onDragStop(dragged as BlockNodeType[])}
          onBeforeDelete={async ({ nodes: ns, edges: es }) => {
            // Delete key: we delete only what is selected ourselves, so blocks inside a deleted
            // box survive (React Flow would delete them with the box).
            const blockIds = ns.filter((n) => n.selected).map((n) => n.id);
            const edgeIds = es.filter((e) => e.selected).map((e) => e.id);
            deleteBlocks(blockIds);
            deleteEdges(edgeIds);
            return false;
          }}
          connectionMode={ConnectionMode.Loose}
          deleteKeyCode={["Delete", "Backspace"]}
          fitView
          fitViewOptions={{ maxZoom: 1, padding: 0.2 }}
          minZoom={0.15}
        >
          <Background gap={20} />
          <Controls />
          <MiniMap pannable zoomable />
        </ReactFlow>
        {termOpen && (
          <ErrorBoundary key={project.id} name="the terminal" compact>
            <TerminalPanel projectId={project.id} folder={project.local_path} onClose={() => setTermOpen(false)} />
          </ErrorBoundary>
        )}
      </main>

      <aside className="right">
        <div className="panel-tabs">
          <button className={panel === "props" ? "active" : ""} onClick={() => setPanel("props")}>Properties</button>
          <button className={panel === "tasks" ? "active" : ""} onClick={() => setPanel("tasks")}>
            Tasks ({project.tasks.filter((t) => !t.done).length})
          </button>
          <button className={panel === "chat" ? "active" : ""} onClick={() => setPanel("chat")}>Chat</button>
          <button className={panel === "git" ? "active" : ""} onClick={() => setPanel("git")}>Git</button>
        </div>
        <ErrorBoundary key={`${panel}-${project.id}`} name={`the ${panel === "props" ? "Properties" : panel} panel`} compact>
        {panel === "git" ? (
          <GitPanel
            key={project.id}
            project={project}
            onLinked={async () => {
              const p = await api.getProject(project.id);
              setProject((cur) => cur && { ...cur, local_path: p.local_path, repo_url: p.repo_url });
            }}
          />
        ) : panel === "chat" ? (
          <ChatPanel key={project.id} projectId={project.id} onDiagramChanged={refresh} />
        ) : panel === "tasks" ? (
          <TasksPanel
            key={selBlock?.id ?? "none"}
            tasks={project.tasks}
            blocks={project.blocks}
            focusBlockId={selBlock?.id ?? null}
            onShowBlock={focusBlock}
            onBuild={(t) => setBuild({ taskId: t.id })}
            onSuggest={async () => {
              const res = await api.aiTasks(project.id);
              setProject((p) => p && { ...p, tasks: [...p.tasks, ...res.tasks] });
              return res.notes;
            }}
            onAdd={async (title, area, blockId) => {
              try {
                putTask(await api.addTask(project.id, title, area, blockId));
              } catch (err) {
                fail(err);
              }
            }}
            onToggle={async (t) => {
              putTask({ ...t, done: !t.done });
              try {
                putTask(await api.updateTask(project.id, t.id, { done: !t.done }));
              } catch (err) {
                putTask(t);
                fail(err);
              }
            }}
            onDelete={async (t) => {
              setProject((p) => p && { ...p, tasks: p.tasks.filter((x) => x.id !== t.id) });
              await api.deleteTask(project.id, t.id).catch(fail);
            }}
          />
        ) : selBlock ? (
          <BlockProperties
            key={selBlock.id}
            block={selBlock}
            groups={project.blocks.filter((b) => {
              if (!isGroup(b.kind) || b.id === selBlock.id) return false;
              // not one of its own children
              for (let p: Block | undefined = b, i = 0; p && i < 20; i++) {
                if (p.parent_id === selBlock.id) return false;
                p = project.blocks.find((x) => x.id === p!.parent_id);
              }
              return true;
            })}
            onSetParent={(parentId) => setParent(selBlock.id, parentId)}
            onSave={(patch) => saveBlock(selBlock.id, patch)}
            onDelete={() => deleteBlocks([selBlock.id])}
          />
        ) : selEdge ? (
          <EdgeProperties
            key={selEdge.id}
            edge={selEdge}
            from={blockName(selEdge.source_id)}
            to={blockName(selEdge.target_id)}
            onSave={async (patch) => {
              try {
                putEdge(await api.updateEdge(project.id, selEdge.id, patch));
              } catch (err) {
                fail(err);
              }
            }}
            onDelete={() => deleteEdges([selEdge.id])}
          />
        ) : (
          <ProjectProperties
            key={`${project.id}:${project.description}`}
            project={project}
            onSave={async (patch) => {
              try {
                const p = await api.updateProject(project.id, patch);
                setProject((cur) => cur && { ...cur, ...patch, name: p.name, description: p.description });
                setProjects(await api.listProjects());
              } catch (err) {
                fail(err);
              }
            }}
          />
        )}
        </ErrorBoundary>
      </aside>

      {error && (
        <div className="toast" onClick={() => setError(null)}>{error} <span className="muted">(click to close)</span></div>
      )}

      {specOpen && (
        <ErrorBoundary name="the specification dialog">
          <SpecDialog project={project} onClose={() => setSpecOpen(false)} />
        </ErrorBoundary>
      )}

      {build && (
        <ErrorBoundary name="Build with Claude">
        <BuildDialog
          project={project}
          selectedBlockIds={nodes.filter((n) => n.selected).map((n) => n.id)}
          taskId={build.taskId}
          onClose={() => setBuild(null)}
          onFinished={reloadTasks}
        />
        </ErrorBoundary>
      )}

      {aiOpen && (
        <ErrorBoundary name="AI Draw">
        <AiDrawDialog
          project={project}
          onClose={() => setAiOpen(false)}
          onSaveDescription={async (description) => {
            const p = await api.updateProject(project.id, { description });
            setProject((cur) => cur && { ...cur, description: p.description });
          }}
          onDraw={async (mode, instructions) => {
            const res = await api.aiDraw(project.id, mode, instructions);
            show(res.project);
            return res.notes;
          }}
        />
        </ErrorBoundary>
      )}

      {spec !== null && (
        <div className="modal-back" onClick={() => setSpec(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <strong>Prompt for Claude</strong>
              <button className="btn" onClick={() => navigator.clipboard.writeText(spec)}>Copy</button>
              <button className="btn" onClick={() => setSpec(null)}>Close</button>
            </div>
            <pre>{spec}</pre>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Editor />
    </ReactFlowProvider>
  );
}
