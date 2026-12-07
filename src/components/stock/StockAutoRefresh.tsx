"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Re-reads the page's live stock as soon as any balance changes, here or in
 * another tab or on another computer. It polls the stock version (a cheap
 * count) every `intervalMs` while the tab is visible, and right away when the
 * tab comes back into view. Only when the version has moved does it refresh:
 * `onChange` if given, otherwise the server data of the page (router.refresh,
 * which keeps what is typed, open or expanded on the page). `url` picks the
 * version polled: stock only (the default), or /api/requests/version, which
 * also moves when requests are added, edited or deleted.
 */
export function StockAutoRefresh({
  version,
  onChange,
  intervalMs = 15_000,
  url = "/api/stock/version",
}: {
  version?: string;
  onChange?: () => void;
  intervalMs?: number;
  url?: string;
}) {
  const router = useRouter();
  const last = useRef<string | undefined>(version);
  const changed = useRef(onChange);
  changed.current = onChange;

  // A server render carries the version it was built from.
  useEffect(() => {
    if (version) last.current = version;
  }, [version]);

  useEffect(() => {
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return;
        const { version: now } = (await res.json()) as { version: string };
        const before = last.current;
        last.current = now;
        if (before !== undefined && before !== now) {
          if (changed.current) changed.current();
          else router.refresh();
        }
      } catch {
        // Offline or the server restarting: try again on the next tick.
      } finally {
        busy = false;
      }
    };
    if (last.current === undefined) void check();
    const timer = window.setInterval(check, intervalMs);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [intervalMs, router, url]);

  return null;
}
