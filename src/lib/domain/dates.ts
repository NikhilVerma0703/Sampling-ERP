// Calendar dates (request date, dispatch date, stock entry date) are plain
// days with no time zone. They travel as "YYYY-MM-DD" strings and are stored in
// @db.Date columns as UTC midnight, so a date never shifts by a day between
// the browser, the server and Excel.

import { format } from "date-fns";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Excel serial day number → ISO date (1900 date system, as Excel on Windows uses). */
export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 36526 || serial > 73051) return null; // 2000-01-01 … 2100-01-01
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(ms);
  return validYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Reads a date typed or stored in a sheet. Accepts Date objects (Excel dates),
 * serial numbers, YYYY-MM-DD, and day-first forms used in India:
 * DD-MM-YYYY, DD/MM/YYYY, DD.MM.YY, "3 Dec 2026", "03-Dec-2026".
 * Month-first (US) dates are deliberately NOT guessed.
 */
export function parseDateInput(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    // exceljs gives Excel dates as UTC midnight of the shown day.
    return validYmd(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate());
  }
  if (typeof raw === "number") return excelSerialToIso(raw);
  const t = String(raw).trim().toLowerCase();
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t\s].*)?$/);
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{2}|\d{4})$/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return validYmd(y, +m[2], +m[1]);
  }
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[-/.\s]+([a-z]{3,9})[-/.,\s]+(\d{2}|\d{4})$/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 4) === "sept" ? "sept" : m[2].slice(0, 3)];
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return mon ? validYmd(y, mon, +m[1]) : null;
  }
  if (/^\d+(\.\d+)?$/.test(t)) return excelSerialToIso(Number(t));
  return null;
}

/** ISO "YYYY-MM-DD" → Date at UTC midnight, for @db.Date columns. */
export function isoToDbDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** @db.Date value → ISO "YYYY-MM-DD". */
export function dbDateToIso(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Today's date in India (the business runs on IST), as ISO. */
export function todayIso(): string {
  const now = new Date(Date.now() + 330 * 60 * 1000);
  return `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
}

/** "2026-12-03" or a @db.Date → "03 Dec 2026". */
export function formatDay(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const iso = typeof value === "string" ? value : dbDateToIso(value);
  const [y, m, d] = iso.split("-").map(Number);
  return format(new Date(y, m - 1, d), "dd MMM yyyy");
}

/** Timestamp → "03 Dec 2026, 4:05 PM" in the viewer's locale time. */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return format(new Date(value), "dd MMM yyyy, h:mm a");
}

export function formatQty(n: number | null | undefined): string {
  if (n == null) return "—";
  return n.toLocaleString("en-IN");
}
