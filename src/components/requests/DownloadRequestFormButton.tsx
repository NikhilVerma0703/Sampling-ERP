// The blank Sampling Request Form (Excel) the In-charge shares with salespersons.
// Generated on each download, so its dropdowns hold the colour master and
// options of that day.

import { FileSpreadsheet } from "lucide-react";
import { cn } from "@/lib/utils";

export function DownloadRequestFormButton({ variant = "secondary", className }: { variant?: "primary" | "secondary"; className?: string }) {
  return (
    <a
      href="/api/templates/request"
      download
      className={cn(variant === "primary" ? "btn-primary" : "btn-secondary", "whitespace-nowrap", className)}
      title="The blank Excel form for salespersons, with today's colour list"
    >
      <FileSpreadsheet className="h-4 w-4" /> Download Request Form (Excel)
    </a>
  );
}
