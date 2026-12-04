// PDF export of an MIS report: A4 landscape, title, applied filters, summary,
// the table with its header repeated on every page, a totals row, the notes,
// and page numbers. Built with pdf-lib (already used for dispatch slips).

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatCell, type ReportColumn } from "@/lib/domain/report-table";
import type { ReportExport } from "@/lib/excel/report-excel";

const BRAND = rgb(0.059, 0.298, 0.361);
const INK = rgb(0.1, 0.1, 0.1);
const GREY = rgb(0.4, 0.4, 0.4);
const RULE = rgb(0.86, 0.86, 0.86);
const ZEBRA = rgb(0.965, 0.973, 0.976);

const W = 841.89; // A4 landscape
const H = 595.28;
const M = 32;
const TABLE_W = W - 2 * M;

/** Replaces characters the standard PDF font can't draw (e.g. Indic scripts, "−") so export never fails. */
const charsets = new WeakMap<PDFFont, Set<number>>();
function safe(s: string, font: PDFFont): string {
  const ok = charsets.get(font) ?? new Set(font.getCharacterSet());
  charsets.set(font, ok);
  return s
    .replace(/−/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .split("")
    .map((ch) => (ok.has(ch.codePointAt(0)!) ? ch : "?"))
    .join("");
}

function fit(s: string, font: PDFFont, size: number, width: number): string {
  let t = safe(s, font);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
  return `${t}...`;
}

/** Wraps a line of prose to the width (for filters and notes). */
function wrap(s: string, font: PDFFont, size: number, width: number): string[] {
  const words = safe(s, font).split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

export async function reportToPdf(r: ReportExport): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(r.title);
  pdf.setCreator("Sampling ERP");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // Column widths: proportional to each column's width, scaled to the page.
  const weights = r.columns.map((c) => c.width ?? 10);
  const scale = TABLE_W / weights.reduce((s, w) => s + w, 0);
  const widths = weights.map((w) => w * scale);
  const xs = widths.reduce<number[]>((acc, w, i) => [...acc, i === 0 ? M : acc[i - 1] + widths[i - 1]], []);
  const size = r.columns.length > 14 ? 6.5 : r.columns.length > 10 ? 7.2 : 8;
  const rowH = size + 6.5;
  const numeric = (c: ReportColumn) => c.kind !== "text" && c.kind !== "date";

  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const text = (s: string, x: number, yy: number, sz: number, f: PDFFont = font, color = INK) => page.drawText(safe(s, f), { x, y: yy, size: sz, font: f, color });

  // Title block (first page).
  text(r.title, M, y - 14, 16, bold, BRAND);
  text(`Sampling ERP · generated ${r.generatedAt}`, M, y - 28, 8, font, GREY);
  y -= 44;
  for (const f of r.filters) {
    for (const line of wrap(f, font, 8.5, TABLE_W)) {
      text(line, M, y, 8.5);
      y -= 11;
    }
  }
  y -= 4;
  for (const line of wrap(r.summary.map((s) => `${s.label}: ${s.value}${s.hint ? ` (${s.hint})` : ""}`).join("   |   "), bold, 8.5, TABLE_W)) {
    text(line, M, y, 8.5, bold);
    y -= 11;
  }
  y -= 8;

  const header = () => {
    // Header labels may need two lines; measure first.
    const lines = r.columns.map((c, i) => wrap(c.label, bold, size, widths[i] - 4).slice(0, 3));
    const h = Math.max(...lines.map((l) => l.length)) * (size + 1.5) + 6;
    page.drawRectangle({ x: M, y: y - h, width: TABLE_W, height: h, color: BRAND });
    lines.forEach((ls, i) =>
      ls.forEach((l, li) => {
        const w = bold.widthOfTextAtSize(l, size);
        const x = numeric(r.columns[i]) ? xs[i] + widths[i] - 2 - w : xs[i] + 2;
        page.drawText(l, { x, y: y - 4 - size - li * (size + 1.5), size, font: bold, color: rgb(1, 1, 1) });
      }),
    );
    y -= h;
  };
  const drawRow = (cells: string[], f: PDFFont, shade: boolean) => {
    if (shade) page.drawRectangle({ x: M, y: y - rowH, width: TABLE_W, height: rowH, color: ZEBRA });
    cells.forEach((c, i) => {
      const t = fit(c, f, size, widths[i] - 4);
      const w = f.widthOfTextAtSize(t, size);
      const x = numeric(r.columns[i]) ? xs[i] + widths[i] - 2 - w : xs[i] + 2;
      page.drawText(t, { x, y: y - rowH + 4.5, size, font: f, color: INK });
    });
    y -= rowH;
  };
  const newPageIfNeeded = (need: number) => {
    if (y - need >= M + 14) return false;
    page = pdf.addPage([W, H]);
    y = H - M;
    return true;
  };

  header();
  if (r.rows.length === 0) {
    y -= 16;
    text("No records match these filters.", M + 4, y, 9, font, GREY);
  }
  r.rows.forEach((row, ri) => {
    if (newPageIfNeeded(rowH)) header();
    drawRow(r.columns.map((c) => formatCell(row[c.key], c.kind)), font, ri % 2 === 1);
  });
  if (r.totals && r.rows.length) {
    if (newPageIfNeeded(rowH + 2)) header();
    page.drawLine({ start: { x: M, y }, end: { x: M + TABLE_W, y }, thickness: 0.8, color: GREY });
    drawRow(r.columns.map((c, i) => (i === 0 ? "Total" : c.total ? formatCell(r.totals![c.key], c.kind) : "")), bold, false);
  }
  page.drawLine({ start: { x: M, y }, end: { x: M + TABLE_W, y }, thickness: 0.4, color: RULE });

  // Notes.
  y -= 16;
  const noteLines = r.notes.flatMap((n) => wrap(`• ${n}`, font, 7.5, TABLE_W));
  if (newPageIfNeeded(20)) y -= 4;
  text("How the figures are counted", M, y, 8.5, bold);
  y -= 11;
  for (const l of noteLines) {
    newPageIfNeeded(10);
    text(l, M, y, 7.5, font, GREY);
    y -= 9.5;
  }

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = `${r.title} · Page ${i + 1} of ${pages.length}`;
    p.drawText(safe(label, font), { x: W - M - font.widthOfTextAtSize(safe(label, font), 7), y: 16, size: 7, font, color: GREY });
  });
  return pdf.save();
}
