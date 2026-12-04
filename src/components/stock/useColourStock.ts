"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { colourStockAction } from "@/app/actions/stock";
import type { StockLine } from "@/lib/domain/stock-options";

/**
 * Keeps live stock loaded for a changing set of colours. Starts from the
 * stock the server sent with the page, then fetches any colour that appears
 * later (e.g. picked while correcting an upload row). `refresh` re-reads all.
 */
export function useColourStock(
  colourIds: string[],
  initial: { lines: StockLine[]; checkedAt: string; colourIds: string[] },
  excludeRequestId?: string,
) {
  const [lines, setLines] = useState<StockLine[]>(initial.lines);
  const [checkedAt, setCheckedAt] = useState(initial.checkedAt);
  const [loading, setLoading] = useState(false);
  const loaded = useRef(new Set(initial.colourIds));

  const load = useCallback(
    async (ids: string[], replaceAll: boolean) => {
      if (ids.length === 0) return;
      setLoading(true);
      const res = await colourStockAction({ colourIds: ids, excludeRequestId });
      setLoading(false);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      ids.forEach((id) => loaded.current.add(id));
      const fetched = new Set(ids);
      setLines((prev) => (replaceAll ? res.data.lines : [...prev.filter((l) => !fetched.has(l.colourId)), ...res.data.lines]));
      setCheckedAt(res.data.checkedAt);
    },
    [excludeRequestId],
  );

  const key = Array.from(new Set(colourIds)).sort().join(",");
  useEffect(() => {
    const missing = key ? key.split(",").filter((id) => !loaded.current.has(id)) : [];
    if (missing.length) void load(missing, false);
  }, [key, load]);

  const refresh = useCallback(() => {
    const all = Array.from(new Set([...loaded.current, ...colourIds]));
    return load(all, true);
  }, [colourIds, load]);

  /** Replaces everything with stock the server just sent (e.g. with an upload preview). */
  const seed = useCallback((next: { lines: StockLine[]; checkedAt: string; colourIds: string[] }) => {
    loaded.current = new Set(next.colourIds);
    setLines(next.lines);
    setCheckedAt(next.checkedAt);
  }, []);

  return { lines, checkedAt, loading, refresh, seed, isLoaded: (id: string) => loaded.current.has(id) };
}
