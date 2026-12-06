import { useEffect, useRef, useState } from "react";
import { LuPencil, LuSend, LuTrash2, LuUndo2 } from "react-icons/lu";
import { api, type ChatMessage, type Project } from "../api";

// Talk to Claude about the project. Claude sees the whole diagram and the task list,
// and (when "Claude can edit the canvas" is on) can change the diagram while it answers.
export function ChatPanel({ projectId, onDiagramChanged }: { projectId: string; onDiagramChanged: (p?: Project) => void }) {
  const [allowEdits, setAllowEdits] = useState(() => localStorage.getItem("chatEdits") !== "off");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.getChat(projectId).then(setMessages).catch((e) => setError(String(e)));
  }, [projectId]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  const send = async () => {
    const content = text.trim();
    if (!content || busy) return;
    setBusy(true);
    setError(null);
    try {
      const [mine, reply] = await api.sendChat(projectId, content, allowEdits);
      // A new edit replaces the older one as the thing Undo works on.
      setMessages((m) => [...m.map((x) => (reply.undoable ? { ...x, undoable: false } : x)), mine, reply]);
      setText("");
      if (reply.changes?.length) onDiagramChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const undo = async (m: ChatMessage) => {
    if (!window.confirm("Undo Claude's changes from this message? Changes you made on the canvas after it are undone too.")) return;
    try {
      const p = await api.undoChatEdits(projectId, m.id);
      onDiagramChanged(p);
      setMessages(await api.getChat(projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleEdits = (on: boolean) => {
    setAllowEdits(on);
    localStorage.setItem("chatEdits", on ? "on" : "off");
  };

  const clear = async () => {
    if (!window.confirm("Clear the whole conversation?")) return;
    await api.clearChat(projectId).catch((e) => setError(String(e)));
    setMessages([]);
  };

  return (
    <div className="chat">
      <div className="props-title">
        Chat with Claude
        {messages.length > 0 && (
          <button className="icon-btn" title="Clear conversation" onClick={clear} style={{ marginLeft: "auto" }}>
            <LuTrash2 size={14} />
          </button>
        )}
      </div>
      <div className="chat-log">
        {messages.length === 0 && !busy && (
          <p className="muted small">
            Ask about the design: what's missing, what's risky, what to build first. Claude sees the diagram and the tasks,
            and can make the changes for you ("add a Redis cache in front of the DB").
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg msg-${m.role}`}>
            <div dir="auto">{m.content}</div>
            {!!m.changes?.length && (
              <div className={`msg-changes${m.undone ? " undone" : ""}`}>
                <div className="msg-changes-title">
                  <LuPencil size={12} /> {m.undone ? "Changes undone" : "Changed on the canvas"}
                  {m.undoable && (
                    <button className="btn small" onClick={() => undo(m)} title="Put the diagram back as it was before this message">
                      <LuUndo2 size={12} /> Undo
                    </button>
                  )}
                </div>
                <ul>{m.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
              </div>
            )}
          </div>
        ))}
        {busy && <div className="msg msg-assistant muted">Claude is thinking...</div>}
        <div ref={bottom} />
      </div>
      {error && <div className="ai-error">{error}</div>}
      <label className="check chat-edits" title="When on, Claude can add, change and connect blocks while it answers. You can always undo.">
        <input type="checkbox" checked={allowEdits} onChange={(e) => toggleEdits(e.target.checked)} />
        Claude can edit the canvas
      </label>
      <div className="chat-input">
        <textarea
          rows={3}
          dir="auto"
          value={text}
          placeholder="Message Claude... (Enter to send, Shift+Enter for a new line)"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button className="btn primary" onClick={send} disabled={busy || !text.trim()} title="Send">
          <LuSend size={14} />
        </button>
      </div>
    </div>
  );
}
