import { useEffect, useMemo, useState } from "react";
import { LuDownload, LuPrinter, LuRefreshCw, LuSparkles } from "react-icons/lu";
import { api, type Project, type SpecDoc } from "../api";
import { downloadFile, printHtml, safeFileName } from "../export/print";
import { specHtml, specMarkdown } from "../export/specDoc";

type Lang = "he" | "en";

// Claude writes a specification document from the diagram; preview it, save as PDF or Markdown.
export function SpecDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [lang, setLang] = useState<Lang>("he");
  const [doc, setDoc] = useState<SpecDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api
      .getSpecDoc(project.id, lang)
      .then((d) => live && setDoc(d))
      .catch((e) => live && setError(String(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [project.id, lang]);

  const html = useMemo(() => (doc ? specHtml(project, doc.content, lang) : ""), [doc, project, lang]);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      setDoc(await api.createSpecDoc(project.id, lang));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const file = `${safeFileName(project.name)} - ${lang === "he" ? "מסמך אפיון" : "Specification"}`;

  return (
    <div className="modal-back" onClick={busy ? undefined : onClose}>
      <div className="modal spec-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <strong>Specification document</strong>
          <div className="seg">
            <button className={lang === "he" ? "active" : ""} onClick={() => setLang("he")} disabled={busy}>עברית</button>
            <button className={lang === "en" ? "active" : ""} onClick={() => setLang("en")} disabled={busy}>English</button>
          </div>
          {doc && (
            <>
              <button className="btn" onClick={() => printHtml(html)} title="Opens the print dialog - choose 'Save as PDF'">
                <LuPrinter size={14} /> Save as PDF
              </button>
              <button className="btn" onClick={() => downloadFile(`${file}.md`, specMarkdown(project, doc.content), "text/markdown")}>
                <LuDownload size={14} /> Markdown
              </button>
              <button className="btn" onClick={generate} disabled={busy} title="Write it again from the current diagram">
                <LuRefreshCw size={14} /> {busy ? "Writing..." : "Regenerate"}
              </button>
            </>
          )}
          <button className="btn" onClick={onClose} disabled={busy}>Close</button>
        </div>

        {error && <div className="ai-error" style={{ margin: 12 }}>{error}</div>}

        {loading ? (
          <div className="spec-empty muted">Loading...</div>
        ) : doc ? (
          <>
            <div className="muted small spec-date">
              Written {new Date(doc.created_at).toLocaleString()} - regenerate after changing the diagram.
            </div>
            <iframe className="spec-preview" title="Specification preview" srcDoc={html} />
          </>
        ) : (
          <div className="spec-empty">
            <p>
              Claude will write a full specification document from your diagram: introduction, system overview,
              every component, interfaces, data, functional and non-functional requirements, and open questions.
            </p>
            <button className="btn primary ai-go" onClick={generate} disabled={busy || project.blocks.length === 0}>
              <LuSparkles size={14} /> {busy ? "Claude is writing... (about a minute)" : lang === "he" ? "Write the document in Hebrew" : "Write the document in English"}
            </button>
            {project.blocks.length === 0 && <p className="muted small">Add some blocks to the diagram first.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
