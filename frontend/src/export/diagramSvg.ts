// Builds a print-quality SVG of the diagram: every block as a card showing its name, technology,
// description and the operations it performs, with the connections drawn between the cards.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Block, Project } from "../api";
import { EDGE_KINDS, KINDS } from "../kinds";
import { esc, isRtl } from "./print";

const FONT = "'Segoe UI', Arial, sans-serif";
const CARD_W = 250;
const PAD = 10;
const HEAD_H = 26;
const NAME_LH = 20;
const TEXT_LH = 15;
const ROW_GAP = 90;
const COL_GAP = 40;
const MAX_DESC_LINES = 5;

let ctx: CanvasRenderingContext2D | null = null;
function measure(text: string, font: string): number {
  ctx ??= document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length * 7;
  ctx.font = font;
  return ctx.measureText(text).width;
}

// Word-wrap `text` to `width` pixels using real font measurements.
function wrap(text: string, font: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\n+/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next, font) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      while (measure(line, font) > width && line.length > 1) {
        // A single word longer than the card: break it.
        let cut = line.length - 1;
        while (cut > 1 && measure(line.slice(0, cut), font) > width) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

type Card = {
  block: Block;
  x: number;
  y: number;
  w: number;
  h: number;
  desc: string[];
  ops: string[][];
};

const F_NAME = `bold 14px ${FONT}`;
const F_TEXT = `12px ${FONT}`;
const F_SMALL = `11px ${FONT}`;
const INNER_W = CARD_W - PAD * 2;

function makeCard(block: Block): Omit<Card, "x" | "y" | "w"> {
  let desc = block.description.trim() ? wrap(block.description.trim(), F_TEXT, INNER_W) : [];
  if (desc.length > MAX_DESC_LINES) desc = [...desc.slice(0, MAX_DESC_LINES - 1), desc[MAX_DESC_LINES - 1] + " …"];
  const ops = block.operations.map((op) => wrap(op, F_SMALL, INNER_W - 12));
  const opsLines = ops.reduce((n, o) => n + o.length, 0);
  const h =
    HEAD_H + PAD + NAME_LH +
    (desc.length ? 4 + desc.length * TEXT_LH : 0) +
    (ops.length ? 8 + 16 + opsLines * TEXT_LH : 0) +
    PAD;
  return { block, h, desc, ops };
}

// Keep the canvas arrangement: blocks at similar heights form a row; rows are stacked
// using each row's tallest card so nothing overlaps once cards show their full text.
function layout(blocks: Block[]): Card[] {
  const cards = blocks.map(makeCard);
  const minX = Math.min(...blocks.map((b) => b.x));
  const sorted = [...cards].sort((a, b) => a.block.y - b.block.y);
  const rows: (typeof cards)[] = [];
  for (const c of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(c.block.y - row[0].block.y) < 80) row.push(c);
    else rows.push([c]);
  }
  const out: Card[] = [];
  let top = 0;
  for (const row of rows) {
    row.sort((a, b) => a.block.x - b.block.x);
    let lastRight = -Infinity;
    for (const c of row) {
      let x = (c.block.x - minX) * 1.35;
      if (x < lastRight + COL_GAP) x = lastRight + COL_GAP;
      lastRight = x + CARD_W;
      out.push({ ...c, x, y: top, w: CARD_W });
    }
    top += Math.max(...row.map((c) => c.h)) + ROW_GAP;
  }
  return out;
}

function text(x: number, y: number, s: string, font: string, color: string, width = INNER_W): string {
  const rtl = isRtl(s);
  // In SVG, "start" follows the text direction: for right-to-left text it is the right edge.
  const anchor = rtl ? `x="${x + width}" text-anchor="start" direction="rtl"` : `x="${x}" text-anchor="start"`;
  const [weight, size] = font.startsWith("bold") ? ["700", font.split(" ")[1]] : ["400", font.split(" ")[0]];
  return `<text ${anchor} y="${y}" font-family="${esc(FONT)}" font-size="${size}" font-weight="${weight}" fill="${color}">${esc(s)}</text>`;
}

function icon(block: Block): string {
  const Icon = (KINDS[block.kind] ?? KINDS.external).icon;
  return renderToStaticMarkup(createElement(Icon, { size: 15, color: "#ffffff" }));
}

function cardSvg(c: Card): string {
  const { block } = c;
  const meta = KINDS[block.kind] ?? KINDS.external;
  const parts: string[] = [];
  const x0 = c.x + PAD;
  parts.push(`<rect x="${c.x}" y="${c.y}" width="${CARD_W}" height="${c.h}" rx="10" fill="#ffffff" stroke="${meta.color}" stroke-width="2"/>`);
  // coloured header with icon, type and technology
  parts.push(`<path d="M${c.x} ${c.y + HEAD_H} V${c.y + 10} a10 10 0 0 1 10 -10 H${c.x + CARD_W - 10} a10 10 0 0 1 10 10 V${c.y + HEAD_H} Z" fill="${meta.color}"/>`);
  parts.push(`<g transform="translate(${x0} ${c.y + 5.5})">${icon(block)}</g>`);
  parts.push(text(x0 + 21, c.y + 18, block.instances > 1 ? `${meta.label} ×${block.instances}` : meta.label, `bold 12px`, "#ffffff", 140));
  if (block.tech) {
    parts.push(`<text x="${c.x + CARD_W - PAD}" y="${c.y + 18}" text-anchor="end" font-family="${esc(FONT)}" font-size="11px" fill="#ffffff">${esc(block.tech)}</text>`);
  }
  let y = c.y + HEAD_H + PAD + 14;
  parts.push(text(x0, y, block.name, F_NAME, "#111827"));
  y += NAME_LH - 14;
  if (c.desc.length) {
    y += 4;
    for (const line of c.desc) {
      y += TEXT_LH;
      parts.push(text(x0, y - 3, line, F_TEXT, "#374151"));
    }
  }
  if (c.ops.length) {
    y += 8;
    parts.push(`<line x1="${x0}" y1="${y}" x2="${x0 + INNER_W}" y2="${y}" stroke="#e5e7eb"/>`);
    y += 16;
    const hebrew = isRtl(block.description + block.operations.join(" "));
    parts.push(text(x0, y - 3, hebrew ? "מה הרכיב עושה" : "What it does", `bold 11px`, meta.color));
    for (const op of c.ops) {
      op.forEach((line, i) => {
        y += TEXT_LH;
        const rtl = isRtl(line);
        if (i === 0) {
          const bx = rtl ? x0 + INNER_W - 3 : x0 + 3;
          parts.push(`<circle cx="${bx}" cy="${y - 7}" r="2" fill="${meta.color}"/>`);
        }
        parts.push(rtl ? text(x0, y - 3, line, F_SMALL, "#374151", INNER_W - 12) : text(x0 + 12, y - 3, line, F_SMALL, "#374151", INNER_W - 12));
      });
    }
  }
  return `<g>${parts.join("")}</g>`;
}

type Rect = { x: number; y: number; w: number; h: number };

// Point where the line from a box's centre towards (tx, ty) leaves the box.
function edgePoint(c: Rect, tx: number, ty: number): [number, number] {
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return [cx, cy];
  const t = Math.min(dx ? c.w / 2 / Math.abs(dx) : Infinity, dy ? c.h / 2 / Math.abs(dy) : Infinity);
  return [cx + dx * t, cy + dy * t];
}

// Positions on the canvas are relative to the parent group; the export needs them absolute.
function absolute(blocks: Block[]): Block[] {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  return blocks.map((b) => {
    let { x, y } = b;
    let p = b.parent_id ? byId.get(b.parent_id) : undefined;
    for (let i = 0; p && i < 20; i++) {
      x += p.x;
      y += p.y;
      p = p.parent_id ? byId.get(p.parent_id) : undefined;
    }
    return { ...b, x, y };
  });
}

type GroupBox = Rect & { block: Block; depth: number };

// Each group is drawn as a dashed box around all the cards inside it (at any depth).
function groupBoxes(blocks: Block[], cards: Card[]): GroupBox[] {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const cardById = new Map(cards.map((c) => [c.block.id, c]));
  const ancestors = (b: Block): string[] => {
    const out: string[] = [];
    let p = b.parent_id ? byId.get(b.parent_id) : undefined;
    for (let i = 0; p && i < 20; i++) {
      out.push(p.id);
      p = p.parent_id ? byId.get(p.parent_id) : undefined;
    }
    return out;
  };
  const boxes: GroupBox[] = [];
  for (const g of blocks.filter((b) => KINDS[b.kind]?.group)) {
    const inside = blocks.filter((b) => ancestors(b).includes(g.id) && cardById.has(b.id)).map((b) => cardById.get(b.id)!);
    if (inside.length === 0) continue;
    const depth = ancestors(g).length;
    const pad = 18;
    const x = Math.min(...inside.map((c) => c.x)) - pad;
    const y = Math.min(...inside.map((c) => c.y)) - pad - 26;
    const r = Math.max(...inside.map((c) => c.x + c.w)) + pad;
    const btm = Math.max(...inside.map((c) => c.y + c.h)) + pad;
    boxes.push({ block: g, depth, x, y, w: r - x, h: btm - y });
  }
  // Outer boxes grow to wrap the inner boxes they contain.
  for (const b of [...boxes].sort((a, c) => c.depth - a.depth)) {
    const parentBox = boxes.find((o) => o.block.id === b.block.parent_id);
    if (!parentBox) continue;
    const x = Math.min(parentBox.x, b.x - 14);
    const y = Math.min(parentBox.y, b.y - 40);
    const r = Math.max(parentBox.x + parentBox.w, b.x + b.w + 14);
    const btm = Math.max(parentBox.y + parentBox.h, b.y + b.h + 14);
    Object.assign(parentBox, { x, y, w: r - x, h: btm - y });
  }
  return boxes.sort((a, c) => a.depth - c.depth);
}

function groupSvg(g: GroupBox): string {
  const meta = KINDS[g.block.kind] ?? KINDS.group;
  const title = `${meta.label}: ${g.block.name}${g.block.tech ? ` (${g.block.tech})` : ""}`;
  return (
    `<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="14" fill="${meta.color}" fill-opacity="0.05" stroke="${meta.color}" stroke-width="1.5" stroke-dasharray="7 5"/>` +
    `<g transform="translate(${g.x + 10} ${g.y + 7})">${renderToStaticMarkup(createElement(meta.icon, { size: 14, color: meta.color }))}</g>` +
    text(g.x + 30, g.y + 19, title, `bold 12px`, meta.color, g.w - 40)
  );
}

export function buildDiagramSvg(project: Project, opts: { title?: boolean } = {}): string {
  if (project.blocks.length === 0) return "";
  const all = absolute(project.blocks);
  const plain = all.filter((b) => !KINDS[b.kind]?.group);
  const cards = layout(plain.length ? plain : all);
  const groups = groupBoxes(all, cards);
  // Move everything right/down if a group box sticks out past the top-left corner.
  const shiftX = Math.max(0, -Math.min(0, ...groups.map((g) => g.x)));
  const shiftY = Math.max(0, -Math.min(0, ...groups.map((g) => g.y)));
  for (const r of [...cards, ...groups]) {
    r.x += shiftX;
    r.y += shiftY;
  }
  const byId = new Map<string, Rect>([...cards.map((c) => [c.block.id, c] as const), ...groups.map((g) => [g.block.id, g] as const)]);

  const edges: string[] = [];
  const labels: string[] = [];
  for (const e of project.edges) {
    const a = byId.get(e.source_id);
    const b = byId.get(e.target_id);
    if (!a || !b) continue;
    const [x1, y1] = edgePoint(a, b.x + b.w / 2, b.y + b.h / 2);
    const [x2, y2] = edgePoint(b, a.x + a.w / 2, a.y + a.h / 2);
    const k = EDGE_KINDS[e.kind] ?? EDGE_KINDS.request;
    const dash = k.dashed || k.animated ? ` stroke-dasharray="6 4"` : "";
    edges.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${k.color}" stroke-width="${k.width ?? 1.6}"${dash} marker-end="url(#arrow-${e.kind in EDGE_KINDS ? e.kind : "request"})"/>`);
    const label = [e.label || (e.kind !== "request" ? k.label : ""), e.protocol].filter(Boolean).join(" · ");
    if (label) {
      const w = measure(label, `11px ${FONT}`) + 12;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      labels.push(
        `<rect x="${mx - w / 2}" y="${my - 10}" width="${w}" height="18" rx="9" fill="#ffffff" stroke="#d1d5db"/>` +
        `<text x="${mx}" y="${my + 3}" text-anchor="middle" font-family="${esc(FONT)}" font-size="11px" fill="#374151">${esc(label)}</text>`
      );
    }
  }

  const M = 30;
  const titleH = opts.title ? 70 : 0;
  const rects: Rect[] = [...cards, ...groups];
  const width = Math.max(...rects.map((c) => c.x + c.w)) + M * 2;
  const height = Math.max(...rects.map((c) => c.y + c.h)) + M * 2 + titleH;
  const header = opts.title
    ? text(M, M + 26, project.name, `bold 26px`, "#111827", width - M * 2) +
      `<line x1="${M}" y1="${M + 44}" x2="${width - M}" y2="${M + 44}" stroke="#e5e7eb"/>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" direction="ltr" style="direction:ltr">
<defs>${Object.entries(EDGE_KINDS)
    .map(([id, k]) => `<marker id="arrow-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${k.color}"/></marker>`)
    .join("")}</defs>
<rect width="100%" height="100%" fill="#ffffff"/>
${header}
<g transform="translate(${M} ${M + titleH})">${groups.map(groupSvg).join("")}${edges.join("")}${cards.map(cardSvg).join("")}${labels.join("")}</g>
</svg>`;
}

// A landscape page: system name, short description, then the diagram scaled to fit.
export function diagramPrintHtml(project: Project): string {
  const svg = buildDiagramSvg(project);
  const dir = isRtl(project.name + project.description) ? "rtl" : "ltr";
  const date = new Date().toLocaleDateString();
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${esc(project.name)} - Architecture</title>
<style>
@page { size: A4 landscape; margin: 12mm; }
body { font-family: ${FONT}; color: #111827; margin: 0; }
h1 { font-size: 24px; margin: 0 0 4px; }
.meta { color: #6b7280; font-size: 12px; margin-bottom: 6px; }
.desc { font-size: 13px; color: #374151; margin: 0 0 10px; max-width: 900px; white-space: pre-wrap; }
.diagram svg { width: 100%; height: auto; max-height: 150mm; }
</style></head><body>
<h1>${esc(project.name)}</h1>
<div class="meta">${
    dir === "rtl"
      ? `ארכיטקטורת מערכת · ${project.blocks.length} רכיבים · ${project.edges.length} חיבורים · ${esc(date)}`
      : `System architecture · ${project.blocks.length} components · ${project.edges.length} connections · ${esc(date)}`
  }</div>
${project.description.trim() ? `<p class="desc">${esc(project.description.trim())}</p>` : ""}
<div class="diagram">${svg}</div>
</body></html>`;
}
