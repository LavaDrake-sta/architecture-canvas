import { useState } from "react";
import { LuSparkles } from "react-icons/lu";
import type { Project } from "../api";

type Mode = "replace" | "complete";

type Props = {
  project: Project;
  onSaveDescription: (description: string) => Promise<void>;
  onDraw: (mode: Mode, instructions: string) => Promise<string>; // resolves to Claude's notes
  onClose: () => void;
};

// Describe the system, then let Claude draw it - or let Claude add what is missing to your own drawing.
export function AiDrawDialog({ project, onSaveDescription, onDraw, onClose }: Props) {
  const hasBlocks = project.blocks.length > 0;
  const [description, setDescription] = useState(project.description);
  const [mode, setMode] = useState<Mode>(hasBlocks ? "complete" : "replace");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (mode === "replace" && !description.trim()) {
      setError("Write a short description of the system first.");
      return;
    }
    if (mode === "replace" && hasBlocks && !window.confirm("Drawing from scratch replaces every block on the canvas. Continue?")) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (description !== project.description) await onSaveDescription(description);
      setNotes(await onDraw(mode, instructions));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onClick={busy ? undefined : onClose}>
      <div className="modal ai-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <LuSparkles size={16} />
          <strong>AI Draw</strong>
          <button className="btn" onClick={onClose} disabled={busy}>Close</button>
        </div>

        {notes !== null ? (
          <div className="ai-body">
            <h4>Done. Claude's notes:</h4>
            <p className="ai-notes">{notes || "(no notes)"}</p>
            <button className="btn primary" onClick={onClose}>Back to the canvas</button>
          </div>
        ) : (
          <div className="ai-body">
            <label className="field">
              <span>System description</span>
              <textarea
                rows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. A marketplace where sellers list products, buyers pay by card, and admins approve sellers..."
              />
            </label>

            <div className="ai-modes">
              <label className={`ai-mode${mode === "replace" ? " active" : ""}`}>
                <input type="radio" checked={mode === "replace"} onChange={() => setMode("replace")} />
                <div>
                  <strong>Claude draws it</strong>
                  <div className="muted small">Builds the whole diagram from the description. Replaces the canvas.</div>
                </div>
              </label>
              <label className={`ai-mode${mode === "complete" ? " active" : ""}${hasBlocks ? "" : " disabled"}`}>
                <input type="radio" checked={mode === "complete"} disabled={!hasBlocks} onChange={() => setMode("complete")} />
                <div>
                  <strong>Complete my drawing</strong>
                  <div className="muted small">Keeps your blocks and adds what Claude thinks is missing.</div>
                </div>
              </label>
            </div>

            <label className="field">
              <span>Extra instructions (optional)</span>
              <input
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="e.g. use PostgreSQL and Redis, keep it simple"
              />
            </label>

            {error && <div className="ai-error">{error}</div>}

            <button className="btn primary ai-go" onClick={run} disabled={busy}>
              <LuSparkles size={14} /> {busy ? "Claude is drawing..." : mode === "replace" ? "Draw the system" : "Add what's missing"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
