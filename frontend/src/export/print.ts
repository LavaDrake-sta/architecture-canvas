// Print an HTML document through a hidden iframe. The browser's print dialog has "Save as PDF",
// which handles Hebrew/RTL text and keeps the diagram as sharp vector graphics.
export function printHtml(html: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  const win = frame.contentWindow!;
  const go = () => {
    win.focus();
    win.print();
    // Remove the frame once the dialog has had time to read it.
    setTimeout(() => frame.remove(), 60_000);
  };
  // Wait for fonts so text measurements and page breaks are final.
  (doc.fonts?.ready ?? Promise.resolve()).then(() => setTimeout(go, 100));
}

export function downloadFile(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const isRtl = (s: string) => /[֐-׿؀-ۿ]/.test(s);

export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").trim() || "architecture";
