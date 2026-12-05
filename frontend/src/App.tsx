import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  Background, ConnectionMode, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider,
  useEdgesState, useNodesState, useReactFlow, type Connection, type Edge,
} from "@xyflow/react";
import { LuFileText, LuPlus, LuSparkles } from "react-icons/lu";
import { api, type ApiEdge, type Block, type BlockKind, type Project, type ProjectSummary, type Task } from "./api";
import { AiDrawDialog } from "./components/AiDrawDialog";
import { BlockNode, type BlockNodeType } from "./components/BlockNode";
import { LayersPanel } from "./components/LayersPanel";
import { Palette } from "./components/Palette";
import { TasksPanel } from "./components/TasksPanel";
import { ChatPanel } from "./components/ChatPanel";
import { ExportMenu } from "./components/ExportMenu";
import { SpecDialog } from "./components/SpecDialog";
import { BlockProperties, EdgeProperties, ProjectProperties } from "./components/PropertiesPanel";
import { DRAG_MIME, KINDS } from "./kinds";

type FlowEdge = Edge<{ edge: ApiEdge }>;

// Defined outside the component so React Flow doesn't re-mount nodes on every render.
const nodeTypes = { block: BlockNode };

const toNode = (b: Block): BlockNodeType => ({ id: b.id, type: "block", position: { x: b.x, y: b.y }, data: { block: b } });
const toEdge = (e: ApiEdge): FlowEdge => ({
  id: e.id,
  source: e.source_id,
  target: e.target_id,
  label: e.label || e.protocol || undefined,
  markerEnd: { type: MarkerType.ArrowClosed },
  data: { edge: e },
});

// Connect each edge at the sides that face each other, so lines run straight between blocks.
function routeEdges(edges: FlowEdge[], nodes: BlockNodeType[]): FlowEdge[] {
  const center = new Map(
    nodes.map((n) => [n.id, { x: n.position.x + (n.measured?.width ?? 190) / 2, y: n.position.y + (n.measured?.height ?? 70) / 2 }])
  );
  return edges.map((e) => {
    const a = center.get(e.source);
    const b = center.get(e.target);
    if (!a || !b) return e;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const vertical = Math.abs(dy) > Math.abs(dx) * 0.6;
    const sourceHandle = vertical ? (dy > 0 ? "b" : "t") : dx > 0 ? "r" : "l";
    const targetHandle = vertical ? (dy > 0 ? "t" : "b") : dx > 0 ? "l" : "r";
    return e.sourceHandle === sourceHandle && e.targetHandle === targetHandle ? e : { ...e, sourceHandle, targetHandle };
  });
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
  const [fitPending, setFitPending] = useState(false);
  const [panel, setPanel] = useState<"props" | "tasks" | "chat">("props");
  const canvasRef = useRef<HTMLDivElement>(null);

  const pid = project?.id;
  const routedEdges = useMemo(() => routeEdges(edges, nodes), [edges, nodes]);
  const selectedNode = nodes.find((n) => n.selected);
  const selectedEdge = edges.find((e) => e.selected);

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  // Show a project on the canvas and zoom to fit it (never closer than 100%).
  const show = useCallback((p: Project) => {
    setProject(p);
    setNodes(p.blocks.map(toNode));
    setEdges(p.edges.map(toEdge));
    setFitPending(true);
  }, [setNodes, setEdges]);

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
    setNodes((ns) => (ns.some((n) => n.id === b.id) ? ns.map((n) => (n.id === b.id ? { ...n, data: { block: b } } : n)) : [...ns, toNode(b)]));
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

  const putTask = (t: Task) =>
    setProject((p) => p && { ...p, tasks: p.tasks.some((x) => x.id === t.id) ? p.tasks.map((x) => (x.id === t.id ? t : x)) : [...p.tasks, t] });

  // ---- actions ----
  const addBlock = async (kind: BlockKind, at?: { x: number; y: number }) => {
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
      const b = await api.addBlock(project.id, { kind, name: uniqueName(kind, project.blocks), x: pos.x, y: pos.y });
      putBlock(b);
      selectBlock(b.id);
    } catch (err) {
      fail(err);
    }
  };

  const saveBlock = async (id: string, patch: Parameters<typeof api.updateBlock>[2]) => {
    if (!pid) return;
    try {
      putBlock(await api.updateBlock(pid, id, patch));
    } catch (err) {
      fail(err);
    }
  };

  const deleteBlocks = async (ids: string[]) => {
    if (!pid || ids.length === 0) return;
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
      putEdge(await api.addEdge(pid, c.source, c.target));
    } catch (err) {
      fail(err);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const kind = e.dataTransfer.getData(DRAG_MIME) as BlockKind;
    if (!kind || !(kind in KINDS)) return;
    addBlock(kind, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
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
        <button className="btn" onClick={showSpec} title="See the prompt Claude will get"><LuFileText size={14} /> Prompt</button>
        <ExportMenu project={project} onSpec={() => setSpecOpen(true)} />
        <button className="btn primary" onClick={() => setAiOpen(true)} title="Let Claude draw or complete the diagram"><LuSparkles size={14} /> AI Draw</button>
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
          onNodeDragStop={(_, __, dragged) => dragged.forEach((n) => saveBlock(n.id, { x: n.position.x, y: n.position.y }))}
          onNodesDelete={(ns) => deleteBlocks(ns.map((n) => n.id))}
          onEdgesDelete={(es) => deleteEdges(es.map((e) => e.id))}
          connectionMode={ConnectionMode.Loose}
          deleteKeyCode={["Delete", "Backspace"]}
          fitView
          fitViewOptions={{ maxZoom: 1, padding: 0.2 }}
        >
          <Background gap={20} />
          <Controls />
          <MiniMap pannable zoomable />
        </ReactFlow>
      </main>

      <aside className="right">
        <div className="panel-tabs">
          <button className={panel === "props" ? "active" : ""} onClick={() => setPanel("props")}>Properties</button>
          <button className={panel === "tasks" ? "active" : ""} onClick={() => setPanel("tasks")}>
            Tasks ({project.tasks.filter((t) => !t.done).length})
          </button>
          <button className={panel === "chat" ? "active" : ""} onClick={() => setPanel("chat")}>Chat</button>
        </div>
        {panel === "chat" ? (
          <ChatPanel key={project.id} projectId={project.id} />
        ) : panel === "tasks" ? (
          <TasksPanel
            key={selBlock?.id ?? "none"}
            tasks={project.tasks}
            blocks={project.blocks}
            focusBlockId={selBlock?.id ?? null}
            onShowBlock={focusBlock}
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
      </aside>

      {error && (
        <div className="toast" onClick={() => setError(null)}>{error} <span className="muted">(click to close)</span></div>
      )}

      {specOpen && <SpecDialog project={project} onClose={() => setSpecOpen(false)} />}

      {aiOpen && (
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
