import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatDay } from "@/lib/domain/dates";
import { transportSummary } from "@/lib/domain/transport";
import { getDispatchForPdf } from "@/lib/server/requests";

export const dynamic = "force-dynamic";

const BRAND = rgb(0.059, 0.298, 0.361);
const GREY = rgb(0.4, 0.4, 0.4);

/** Printable dispatch slip: what was issued, to whom, and how it was sent. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await getDispatchForPdf(id);
  if (!d) return new NextResponse("Not found", { status: 404 });

  const pdf = await PDFDocument.create();
  pdf.setTitle(`${d.dispatchNo} — ${d.request.requestNo}`);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595.28, 841.89]); // A4
  const M = 40;
  let y = 800;

  const text = (p: PDFPage, s: string, x: number, yy: number, size = 10, f: PDFFont = font, color = rgb(0, 0, 0)) =>
    p.drawText(clip(s, f, size, 515 - (x - M)), { x, y: yy, size, font: f, color });

  text(page, "SAMPLE DISPATCH SLIP", M, y, 16, bold, BRAND);
  text(page, d.dispatchNo, 420, y, 12, bold);
  y -= 26;
  const info: [string, string][] = [
    ["Request ID", d.request.requestNo],
    ["Customer", d.request.customerName],
    ["Requested By", d.request.salesperson],
    ["Request date", formatDay(d.request.requestDate)],
    ["Dispatch date", formatDay(d.dispatchDate)],
    ["Transport", transportSummary(d)],
  ];
  for (const [k, v] of info) {
    text(page, k, M, y, 9, font, GREY);
    text(page, v, M + 90, y, 10, bold);
    y -= 15;
  }
  if (d.remarks) {
    text(page, "Remarks", M, y, 9, font, GREY);
    text(page, d.remarks, M + 90, y, 10);
    y -= 15;
  }
  y -= 10;

  const cols = [
    { h: "#", x: M, w: 20 },
    { h: "Colour", x: M + 22, w: 170 },
    { h: "Series · Code", x: M + 195, w: 100 },
    { h: "Size", x: M + 298, w: 50 },
    { h: "Thickness", x: M + 350, w: 55 },
    { h: "Finish", x: M + 408, w: 55 },
    { h: "Qty", x: M + 480, w: 35 },
  ];
  const header = () => {
    page.drawRectangle({ x: M - 4, y: y - 5, width: 523, height: 18, color: BRAND });
    for (const c of cols) text(page, c.h, c.x, y, 9, bold, rgb(1, 1, 1));
    y -= 20;
  };
  header();
  let total = 0;
  d.lines.forEach((l, i) => {
    if (y < 90) {
      page = pdf.addPage([595.28, 841.89]);
      y = 800;
      header();
    }
    const it = l.requestItem;
    const cells = [String(i + 1), it.colour.name, `${it.colour.series.name}${it.colour.code ? ` · ${it.colour.code}` : ""}`, it.size.value, it.thickness.value, it.finish.value, String(l.quantity)];
    cells.forEach((c, ci) => text(page, c, cols[ci].x, y, 9, ci === 6 ? bold : font));
    page.drawLine({ start: { x: M - 4, y: y - 5 }, end: { x: M + 519, y: y - 5 }, thickness: 0.4, color: rgb(0.85, 0.85, 0.85) });
    total += l.quantity;
    y -= 17;
  });
  y -= 4;
  text(page, "Total pieces", M + 400, y, 10, bold);
  text(page, String(total), M + 480, y, 10, bold);

  y = Math.min(y - 60, 120);
  page.drawLine({ start: { x: M, y }, end: { x: M + 160, y }, thickness: 0.6, color: GREY });
  page.drawLine({ start: { x: M + 320, y }, end: { x: M + 515, y }, thickness: 0.6, color: GREY });
  text(page, "Issued by (Sampling In-charge)", M, y - 12, 8, font, GREY);
  text(page, "Received by", M + 320, y - 12, 8, font, GREY);

  const bytes = await pdf.save();
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${d.dispatchNo}.pdf"` },
  });
}

/** Shortens text to fit a width (Helvetica can't wrap on its own); also strips characters WinAnsi can't encode. */
function clip(s: string, f: PDFFont, size: number, width: number): string {
  let t = s.replace(/[^\x20-\x7E -ÿ]/g, (ch) => (ch === "×" ? "x" : ch === "·" ? "·" : "-"));
  if (f.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && f.widthOfTextAtSize(t + "…", size) > width) t = t.slice(0, -1);
  return t + "...";
}
