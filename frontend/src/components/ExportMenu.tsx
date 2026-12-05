import { useEffect, useRef, useState } from "react";
import { LuChevronDown, LuFileDown, LuFileText, LuImage } from "react-icons/lu";
import type { Project } from "../api";
import { buildDiagramSvg, diagramPrintHtml } from "../export/diagramSvg";
import { downloadFile, printHtml, safeFileName } from "../export/print";

type Props = { project: Project; onSpec: () => void };

export function ExportMenu({ project, onSpec }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const empty = project.blocks.length === 0;
  const run = (fn: () => void) => () => {
    setOpen(false);
    if (empty) {
      window.alert("The diagram is empty - add some blocks first.");
      return;
    }
    fn();
  };

  return (
    <div className="menu" ref={ref}>
      <button className="btn" onClick={() => setOpen(!open)}>
        <LuFileDown size={14} /> Export <LuChevronDown size={12} />
      </button>
      {open && (
        <div className="menu-list">
          <button onClick={run(() => printHtml(diagramPrintHtml(project)))}>
            <LuFileDown size={15} />
            <div><strong>Diagram as PDF</strong><span>System name, description and the full diagram</span></div>
          </button>
          <button onClick={run(() => downloadFile(`${safeFileName(project.name)}.svg`, buildDiagramSvg(project, { title: true }), "image/svg+xml"))}>
            <LuImage size={15} />
            <div><strong>Diagram as image (SVG)</strong><span>Sharp at any size, opens in any browser</span></div>
          </button>
          <button onClick={run(onSpec)}>
            <LuFileText size={15} />
            <div><strong>Specification document</strong><span>Claude writes it in Hebrew or English</span></div>
          </button>
        </div>
      )}
    </div>
  );
}
