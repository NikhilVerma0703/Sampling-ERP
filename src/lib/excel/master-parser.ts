// Reads the colour master workbook (Series → Colour Code → Colour Name).
//
// Supports two layouts:
//  1. The company's "PACIFIC Colors | Master Sheet" layout: a "COLOR CODES"
//     sheet with one PAIR of columns per series (code, name) under a series
//     heading, plus an optional status sheet with SERIES / COLOR / CON-DIS
//     columns (the "Discontinued" sheet). The status sheet sets each colour's
//     Continued/Discontinued status and contributes colours that have no code.
//  2. A flat sheet with headings Series | Colour Code | Colour Name [| Status].
//
// The parser only reads; the import screen shows every row before anything
// is written, and suspicious rows are left unticked for the In-charge.

import ExcelJS from "exceljs";
import { aliasKeys, levenshtein } from "@/lib/domain/colours";
import { cleanText, normKey } from "@/lib/domain/normalize";
import { cellText, findHeaderRow } from "./cells";

export type MasterRow = {
  series: string;
  code: string | null;
  name: string;
  status: "ACTIVE" | "DISCONTINUED" | null;
  sheet: string;
  row: number;
  /** Reasons to double-check this row before importing it. */
  warnings: string[];
};

export type ParsedMaster = { ok: true; rows: MasterRow[]; notes: string[] } | { ok: false; error: string };

/** A colour code: 1001, or with a series letter in front, as the Eclipse series writes them (E-5001). */
const isCode = (s: string) => /^(?:[A-Za-z]{1,3}-?)?\d{3,6}$/.test(s);

/** A series heading as the sheet writes it ("ECLIPSE SERIES") → the series name the ERP uses ("Eclipse"). */
function seriesName(heading: string): string {
  const name = cleanText(heading.replace(/\s+series\s*$/i, "")) || heading;
  if (name !== name.toUpperCase() || !/[A-Z]/.test(name)) return name;
  return name.toLowerCase().replace(/(^|\s)(\S)/g, (_, gap: string, ch: string) => gap + ch.toUpperCase());
}

export async function parseColourMaster(data: ArrayBuffer | Buffer): Promise<ParsedMaster> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data as ArrayBuffer);
  } catch {
    return { ok: false, error: "This file could not be read as an Excel workbook (.xlsx)." };
  }

  const notes: string[] = [];
  let primary: MasterRow[] = [];
  let statusRows: MasterRow[] = [];

  for (const ws of wb.worksheets) {
    const flat = findHeaderRow(
      ws,
      {
        series: ["series", "colour series", "color series"],
        code: ["colour code", "color code", "code"],
        name: ["colour name", "color name", "colour", "color"],
        status: ["status", "con dis", "con dis status", "continued discontinued"],
      },
      ["series", "name"],
    );
    if (flat.missing.length === 0) {
      const rows = readFlat(ws, flat.row, flat.columns);
      if (flat.columns.code != null) {
        primary.push(...rows);
        notes.push(`Sheet "${ws.name}": ${rows.length} colours (Series / Code / Name columns).`);
      } else {
        statusRows.push(...rows);
        notes.push(`Sheet "${ws.name}": ${rows.length} colours with status, used for Continued/Discontinued and colours without codes.`);
      }
      continue;
    }
    const paired = readPairedSeries(ws);
    if (paired.length > 0) {
      primary.push(...paired);
      notes.push(`Sheet "${ws.name}": ${paired.length} colours with codes (one column pair per series).`);
    }
  }

  if (primary.length === 0 && statusRows.length === 0) {
    return {
      ok: false,
      error: "No colours were found. The sheet needs Series / Colour Code / Colour Name columns, or the PACIFIC colour-code layout.",
    };
  }

  // Merge the status sheet into the primary list.
  const rows = [...primary];
  for (const s of statusRows) {
    const sameSeries = rows.filter((p) => normKey(p.series) === normKey(s.series));
    const sKeys = aliasKeys(s.name);
    const first = sKeys[0] ?? normKey(s.name);
    const hit = sameSeries.find((p) => {
      const pKeys = aliasKeys(p.name);
      return normKey(p.name) === normKey(s.name) || pKeys.includes(first) || (s.code && p.code === s.code);
    });
    if (hit) {
      if (s.status && !hit.status) hit.status = s.status;
      continue;
    }
    // Not in the coded list: a colour without a code. Strip notes such as "(Same as Venus Glow)".
    const cleanName = cleanText(s.name.replace(/\((?:same as|aka)[^)]*\)/i, "").replace(/\(\d{3,6}\)/, ""));
    const row: MasterRow = { ...s, name: cleanName || s.name, warnings: [...s.warnings] };
    const similar = sameSeries.find((p) => similarName(p.name, row.name));
    if (similar) row.warnings.push(`Looks like "${similar.name}" (${similar.code ?? "no code"}) — possibly the same colour spelt differently`);
    if (sameSeries.length === 0 && primary.length > 0) row.warnings.push(`Series "${s.series}" is not in the colour-code sheet`);
    rows.push(row);
  }

  // Duplicate codes / names inside the file.
  const byCode = new Map<string, MasterRow>();
  const byName = new Map<string, MasterRow>();
  for (const r of rows) {
    if (r.code) {
      const d = byCode.get(r.code);
      if (d) r.warnings.push(`Code ${r.code} is also used by "${d.name}" (${d.sheet} row ${d.row})`);
      else byCode.set(r.code, r);
    }
    const nk = `${normKey(r.series)}|${normKey(r.name)}`;
    const dn = byName.get(nk);
    if (dn) r.warnings.push(`"${r.name}" appears twice in ${r.series} (also ${dn.sheet} row ${dn.row})`);
    else byName.set(nk, r);
  }
  return { ok: true, rows, notes };
}

function similarName(a: string, b: string): boolean {
  const x = normKey(a), y = normKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.abs(x.length - y.length) > 2) return false;
  // Edit distance, so a dropped or extra letter ("Alabster") is caught too.
  return levenshtein(x, y) <= (Math.min(x.length, y.length) <= 5 ? 1 : 2);
}

function sanityWarnings(name: string): string[] {
  const w: string[] = [];
  if (normKey(name).length < 3) w.push(`Name "${name}" is very short — probably incomplete in the sheet`);
  return w;
}

function parseStatus(text: string): MasterRow["status"] {
  const k = normKey(text);
  if (!k) return null;
  if (k.startsWith("dis")) return "DISCONTINUED";
  if (k.startsWith("con") || k === "active") return "ACTIVE";
  return null;
}

function readFlat(ws: ExcelJS.Worksheet, headerRow: number, cols: Partial<Record<"series" | "code" | "name" | "status", number>>): MasterRow[] {
  const out: MasterRow[] = [];
  // Some sheets carry a remarks column saying "DISCONTINUED ALREADY" — use it as a status hint.
  let remarksCol: number | null = null;
  ws.getRow(headerRow).eachCell((c, col) => {
    if (normKey(cellText(c.value)) === "remarks") remarksCol = col;
  });
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const series = cleanText(cellText(row.getCell(cols.series!).value));
    const name = cleanText(cellText(row.getCell(cols.name!).value));
    if (!series || !name) continue;
    const codeRaw = cols.code ? cellText(row.getCell(cols.code).value) : "";
    let status = cols.status ? parseStatus(cellText(row.getCell(cols.status).value)) : null;
    if (remarksCol && /discontinued/i.test(cellText(row.getCell(remarksCol).value))) status = "DISCONTINUED";
    out.push({
      series,
      code: codeRaw ? codeRaw.replace(/\.0+$/, "") : null,
      name,
      status,
      sheet: ws.name,
      row: r,
      warnings: sanityWarnings(name),
    });
  }
  return out;
}

/** The PACIFIC layout: for each column c, a series heading above a run of (code in c, name in c+1). */
function readPairedSeries(ws: ExcelJS.Worksheet): MasterRow[] {
  const out: MasterRow[] = [];
  const maxCol = ws.columnCount;
  for (let c = 1; c < maxCol; c++) {
    let firstRow = -1;
    for (let r = 1; r <= Math.min(ws.rowCount, 30); r++) {
      const code = cellText(ws.getCell(r, c).value);
      const name = cellText(ws.getCell(r, c + 1).value);
      if (isCode(code) && name && !isCode(name)) {
        firstRow = r;
        break;
      }
    }
    if (firstRow < 2) continue;
    // The heading is the nearest text above the first code: the Eclipse block leaves blank rows between them.
    let heading = "";
    for (let r = firstRow - 1; r >= 1 && !heading; r--) {
      heading = cleanText(cellText(ws.getCell(r, c).value) || cellText(ws.getCell(r, c + 1).value));
    }
    if (!heading || isCode(heading)) continue;
    const series = seriesName(heading);
    for (let r = firstRow; r <= ws.rowCount; r++) {
      const code = cellText(ws.getCell(r, c).value).replace(/\.0+$/, "");
      const name = cleanText(cellText(ws.getCell(r, c + 1).value));
      if (!code && !name) continue;
      if (!name) continue;
      out.push({
        series,
        code: isCode(code) ? code : null,
        name,
        status: null,
        sheet: ws.name,
        row: r,
        warnings: sanityWarnings(name),
      });
    }
    c++; // the name column is consumed
  }
  return out;
}
