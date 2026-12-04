import { useEffect, useRef, useState } from "react";
import { LuSend, LuTrash2 } from "react-icons/lu";
import { api, type ChatMessage } from "../api";

// Talk to Claude about the project. Claude sees the whole diagram and the task list.
export function ChatPanel({ projectId }: { projectId: string }) {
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
      const [mine, reply] = await api.sendChat(projectId, content);
      setMessages((m) => [...m, mine, reply]);
      setText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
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
            Ask about the design: what's missing, what's risky, what to build first. Claude sees the diagram and the tasks.
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg msg-${m.role}`} dir="auto">{m.content}</div>
        ))}
        {busy && <div className="msg msg-assistant muted">Claude is thinking...</div>}
        <div ref={bottom} />
      </div>
      {error && <div className="ai-error">{error}</div>}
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
