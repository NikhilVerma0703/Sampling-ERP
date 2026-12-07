import { FileSpreadsheet, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Download Excel (.xlsx) and Download PDF of a list: the records its applied
 * filters select (all pages), in the order shown. `href` is the export route
 * with the list's query string; the PDF is the same URL with format=pdf.
 */
export function ExportButtons({ href, small }: { href: string; small?: boolean }) {
  const url = (format: "xlsx" | "pdf") => {
    const [path, qs = ""] = href.split("?");
    const u = new URLSearchParams(qs);
    if (format === "pdf") u.set("format", "pdf");
    else u.delete("format");
    const s = u.toString();
    return s ? `${path}?${s}` : path;
  };
  const cls = cn("btn-secondary", small && "btn-sm");
  const icon = small ? "h-3.5 w-3.5" : "h-4 w-4";
  return (
    <>
      <a href={url("xlsx")} download className={cls} title="Excel file of the records shown, with the filters applied (all pages)">
        <FileSpreadsheet className={icon} /> Download Excel (.xlsx)
      </a>
      <a href={url("pdf")} download className={cls} title="Print-ready PDF of the records shown, with the filters applied (all pages)">
        <FileText className={icon} /> Download PDF
      </a>
    </>
  );
}
