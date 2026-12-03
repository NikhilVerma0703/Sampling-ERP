"use client";

import { useState } from "react";
import { FileSpreadsheet, ListPlus } from "lucide-react";
import { cn } from "@/lib/utils";

export function StockTabs({ manual, upload }: { manual: React.ReactNode; upload: React.ReactNode }) {
  const [tab, setTab] = useState<"manual" | "upload">("manual");
  return (
    <div>
      <div className="mb-4 inline-flex rounded-lg border border-gray-200 bg-white p-1 shadow-sm">
        {[
          { id: "manual" as const, label: "Enter lines", icon: ListPlus },
          { id: "upload" as const, label: "Upload Excel", icon: FileSpreadsheet },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm", tab === t.id ? "bg-brand text-white" : "text-gray-600 hover:bg-gray-50")}
          >
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>
      <div className={tab === "manual" ? "" : "hidden"}>{manual}</div>
      <div className={tab === "upload" ? "" : "hidden"}>{upload}</div>
    </div>
  );
}
