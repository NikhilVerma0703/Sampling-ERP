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

/** A cell's text on up to `max` lines; long words are broken, and only an overflow beyond `max` lines is cut. */
function wrapCell(s: string, font: PDFFont, size: number, width: number, max = 4): string[] {
  const out: string[] = [];
  for (const line of wrap(s, font, size, width)) {
    let rest = line;
    while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
      let n = rest.length - 1;
      while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > width) n--;
      out.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    out.push(rest);
  }
  if (out.length <= max) return out.length ? out : [""];
  return [...out.slice(0, max - 1), fit(out.slice(max - 1).join(" "), font, size, width)];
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

/**
 * Column widths from the content, at the largest font size that fits:
 * numbers, dates and single words (IDs, codes, header words) never wrap or get
 * cut; text columns share what is left and wrap onto more lines.
 */
function layoutColumns(r: ReportExport, font: PDFFont, bold: PDFFont, numeric: (c: ReportColumn) => boolean) {
  const PAD = 8;
  const sample = r.rows.length > 1500 ? r.rows.slice(0, 1500) : r.rows;
  const cells = r.columns.map((c) => [...sample, ...(r.totals ? [r.totals] : [])].map((row) => formatCell(row[c.key], c.kind)));
  const words = (s: string) => s.split(/\s+/).filter(Boolean);
  for (const size of [8, 7.5, 7, 6.5, 6]) {
    const w = (s: string, f: PDFFont = font) => f.widthOfTextAtSize(safe(s, f), size);
    const headerWord = r.columns.map((c) => Math.max(0, ...words(c.label).map((x) => w(x, bold))));
    const natural = r.columns.map((c, i) => Math.max(headerWord[i], ...cells[i].map((t) => w(t))) + PAD);
    // Narrowest a column may get: whole cells for numbers and dates, the longest word (max ~110pt) for text.
    const min = r.columns.map((c, i) =>
      numeric(c) || c.kind === "date" ? natural[i] : Math.min(natural[i], Math.max(headerWord[i], Math.min(110, Math.max(0, ...cells[i].flatMap(words).map((x) => w(x)))) ) + PAD),
    );
    const total = natural.reduce((s, x) => s + x, 0);
    if (total <= TABLE_W) return { size, widths: natural.map((x) => (x * TABLE_W) / total) };
    const minTotal = min.reduce((s, x) => s + x, 0);
    if (minTotal > TABLE_W) continue;
    // Start every column at its minimum, then share the spare width in proportion to what each still wants.
    const spare = TABLE_W - minTotal;
    const want = natural.map((x, i) => x - min[i]);
    const wantTotal = want.reduce((s, x) => s + x, 0) || 1;
    return { size, widths: min.map((x, i) => x + (spare * want[i]) / wantTotal) };
  }
  // Very wide tables: proportional to the configured widths at the smallest size.
  const weights = r.columns.map((c) => c.width ?? 10);
  const sum = weights.reduce((s, x) => s + x, 0);
  return { size: 6, widths: weights.map((x) => (x * TABLE_W) / sum) };
}

export async function reportToPdf(r: ReportExport): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(r.title);
  pdf.setCreator("Sampling ERP");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const numeric = (c: ReportColumn) => c.kind !== "text" && c.kind !== "date";
  const { size, widths } = layoutColumns(r, font, bold, numeric);
  const xs = widths.reduce<number[]>((acc, w, i) => [...acc, i === 0 ? M : acc[i - 1] + widths[i - 1]], []);
  const rowH = size + 6.5;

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
  for (const line of r.summary.length ? wrap(r.summary.map((s) => `${s.label}: ${s.value}${s.hint ? ` (${s.hint})` : ""}`).join("   |   "), bold, 8.5, TABLE_W) : []) {
    text(line, M, y, 8.5, bold);
    y -= 11;
  }
  y -= 8;

  const header = () => {
    // Header labels may need two lines; measure first.
    const lines = r.columns.map((c, i) => wrap(c.label, bold, size, widths[i] - 7).slice(0, 3));
    const h = Math.max(...lines.map((l) => l.length)) * (size + 1.5) + 6;
    page.drawRectangle({ x: M, y: y - h, width: TABLE_W, height: h, color: BRAND });
    lines.forEach((ls, i) =>
      ls.forEach((l, li) => {
        const w = bold.widthOfTextAtSize(l, size);
        const x = numeric(r.columns[i]) ? xs[i] + widths[i] - 3.5 - w : xs[i] + 3.5;
        page.drawText(l, { x, y: y - 4 - size - li * (size + 1.5), size, font: bold, color: rgb(1, 1, 1) });
      }),
    );
    y -= h;
  };
  const lineH = size + 2;
  /** Text cells wrap onto more lines (so nothing is lost); numbers and dates stay on one. */
  const layoutRow = (cells: string[], f: PDFFont) => cells.map((c, i) => (numeric(r.columns[i]) || r.columns[i].kind === "date" ? [fit(c, f, size, widths[i] - 7)] : wrapCell(c, f, size, widths[i] - 7)));
  const heightOf = (lines: string[][]) => rowH + (Math.max(1, ...lines.map((l) => l.length)) - 1) * lineH;
  const drawRow = (lines: string[][], f: PDFFont, shade: boolean) => {
    const h = heightOf(lines);
    if (shade) page.drawRectangle({ x: M, y: y - h, width: TABLE_W, height: h, color: ZEBRA });
    lines.forEach((ls, i) =>
      ls.forEach((t, li) => {
        const w = f.widthOfTextAtSize(t, size);
        const x = numeric(r.columns[i]) ? xs[i] + widths[i] - 3.5 - w : xs[i] + 3.5;
        page.drawText(t, { x, y: y - rowH + 4.5 - li * lineH, size, font: f, color: INK });
      }),
    );
    page.drawLine({ start: { x: M, y: y - h }, end: { x: M + TABLE_W, y: y - h }, thickness: 0.25, color: RULE });
    y -= h;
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
    const lines = layoutRow(r.columns.map((c) => formatCell(row[c.key], c.kind)), font);
    if (newPageIfNeeded(heightOf(lines))) header();
    drawRow(lines, font, ri % 2 === 1);
  });
  if (r.totals && r.rows.length) {
    const lines = layoutRow(r.columns.map((c, i) => (i === 0 ? "Total" : c.total ? formatCell(r.totals![c.key], c.kind) : "")), bold);
    if (newPageIfNeeded(heightOf(lines) + 2)) header();
    page.drawLine({ start: { x: M, y }, end: { x: M + TABLE_W, y }, thickness: 0.8, color: GREY });
    drawRow(lines, bold, false);
  }
  page.drawLine({ start: { x: M, y }, end: { x: M + TABLE_W, y }, thickness: 0.4, color: RULE });

  // Notes.
  if (r.notes.length) {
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
  }

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = `${r.title} · Page ${i + 1} of ${pages.length}`;
    p.drawText(safe(label, font), { x: W - M - font.widthOfTextAtSize(safe(label, font), 7), y: 16, size: 7, font, color: GREY });
  });
  return pdf.save();
}
