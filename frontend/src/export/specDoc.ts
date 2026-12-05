// Turns the structured specification Claude writes into a printable HTML page or Markdown.
import type { Project } from "../api";
import { buildDiagramSvg } from "./diagramSvg";
import { esc } from "./print";

export type SpecSection = {
  heading: string;
  level: 1 | 2;
  paragraphs?: string[];
  bullets?: string[];
  table?: { columns: string[]; rows: string[][] };
};

export type SpecContent = { title: string; summary: string; sections: SpecSection[] };

const LABELS = {
  he: { figure: "איור 1: ארכיטקטורת המערכת", toc: "תוכן עניינים", summary: "תקציר", generated: "נוצר באמצעות Architecture Canvas" },
  en: { figure: "Figure 1: System architecture", toc: "Contents", summary: "Summary", generated: "Generated with Architecture Canvas" },
};

export function specHtml(project: Project, doc: SpecContent, language: "he" | "en"): string {
  const L = LABELS[language];
  const dir = language === "he" ? "rtl" : "ltr";
  const date = new Date().toLocaleDateString(language === "he" ? "he-IL" : "en-GB");
  const svg = buildDiagramSvg(project);

  let chapter = 0;
  let sub = 0;
  const toc: string[] = [];
  const body = doc.sections
    .map((s, i) => {
      let num: string;
      if (s.level === 1) {
        chapter++;
        sub = 0;
        num = `${chapter}.`;
      } else {
        sub++;
        num = `${chapter}.${sub}`;
      }
      const id = `s${i}`;
      // <bdi> keeps numbers and English names in the right place inside Hebrew text.
      const title = `<bdi>${num}</bdi> <bdi>${esc(s.heading)}</bdi>`;
      if (s.level === 1) toc.push(`<li><a href="#${id}">${title}</a></li>`);
      const tag = s.level === 1 ? "h2" : "h3";
      const paras = (s.paragraphs ?? []).map((p) => `<p>${esc(p)}</p>`).join("");
      const bullets = s.bullets?.length ? `<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : "";
      const table = s.table?.columns?.length
        ? `<table><thead><tr>${s.table.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${s.table.rows
            .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`
        : "";
      return `<section><${tag} id="${id}">${title}</${tag}>${paras}${bullets}${table}</section>`;
    })
    .join("\n");

  return `<!doctype html><html dir="${dir}" lang="${language}"><head><meta charset="utf-8"><title>${esc(doc.title)}</title>
<style>
@page { size: A4; margin: 18mm 16mm; }
body { font-family: 'Segoe UI', Arial, sans-serif; color: #1f2937; font-size: 12.5px; line-height: 1.6; margin: 0 auto; max-width: 820px; padding: 16px; }
.cover { border-bottom: 3px solid #4f46e5; padding-bottom: 14px; margin-bottom: 18px; }
.cover h1 { font-size: 28px; margin: 0 0 6px; color: #111827; }
.cover .meta { color: #6b7280; font-size: 12px; }
.summary { background: #f5f7ff; border-inline-start: 4px solid #4f46e5; padding: 10px 14px; margin: 14px 0; }
.toc ol { margin: 4px 0; padding-inline-start: 4px; list-style: none; }
.toc a { color: inherit; text-decoration: none; }
figure { margin: 18px 0; text-align: center; break-inside: avoid; }
figure svg { width: 100%; height: auto; max-height: 200mm; border: 1px solid #e5e7eb; border-radius: 6px; }
figcaption { color: #6b7280; font-size: 11px; margin-top: 4px; }
h2 { font-size: 19px; color: #312e81; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; margin: 26px 0 8px; break-after: avoid; }
h3 { font-size: 15px; color: #111827; margin: 16px 0 6px; break-after: avoid; }
p { margin: 6px 0; }
ul { margin: 4px 0 8px; padding-inline-start: 22px; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 11.5px; break-inside: auto; }
th, td { border: 1px solid #d1d5db; padding: 5px 7px; text-align: start; vertical-align: top; }
th { background: #eef2ff; }
tr { break-inside: avoid; }
.footer { color: #9ca3af; font-size: 10px; margin-top: 30px; text-align: center; }
</style></head><body>
<div class="cover">
  <h1>${esc(doc.title)}</h1>
  <div class="meta">${esc(project.name)} · ${esc(date)}</div>
</div>
<div class="summary"><strong>${L.summary}:</strong> ${esc(doc.summary)}</div>
<nav class="toc"><strong>${L.toc}</strong><ol>${toc.join("")}</ol></nav>
${svg ? `<figure>${svg}<figcaption>${L.figure}</figcaption></figure>` : ""}
${body}
<div class="footer">${L.generated}</div>
</body></html>`;
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function specMarkdown(project: Project, doc: SpecContent): string {
  const out: string[] = [`# ${doc.title}`, "", `_${project.name}_`, "", `> ${doc.summary}`, ""];
  let chapter = 0;
  let sub = 0;
  for (const s of doc.sections) {
    const num = s.level === 1 ? `${++chapter}` : `${chapter}.${++sub}`;
    if (s.level === 1) sub = 0;
    out.push(`${s.level === 1 ? "##" : "###"} ${num}. ${s.heading}`, "");
    for (const p of s.paragraphs ?? []) out.push(p, "");
    if (s.bullets?.length) out.push(...s.bullets.map((b) => `- ${b}`), "");
    if (s.table?.columns?.length) {
      out.push(`| ${s.table.columns.map(cell).join(" | ")} |`, `| ${s.table.columns.map(() => "---").join(" | ")} |`);
      out.push(...s.table.rows.map((r) => `| ${r.map(cell).join(" | ")} |`), "");
    }
  }
  return out.join("\n");
}
