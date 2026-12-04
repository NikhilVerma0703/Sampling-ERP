import { describe, expect, it } from "vitest";
import { inSection, NAV_SECTIONS, tabActive } from "@/components/layout/navigation";

// Every page of the app (detail pages by example).
const PAGES = [
  "/uploads",
  "/request-form",
  "/uploads/history",
  "/uploads/history/abc",
  "/requests",
  "/requests/abc",
  "/history",
  "/dispatches",
  "/inventory",
  "/inventory/add",
  "/inventory/transactions",
  "/mis",
  "/mis/reports/colours",
  "/colours",
];

describe("sidebar navigation", () => {
  it("has six sections in workflow order", () => {
    expect(NAV_SECTIONS.map((s) => s.label)).toEqual([
      "Request Intake",
      "Request Management",
      "Dispatch Tracking",
      "Inventory",
      "Sampling MIS & Reports",
      "Colour Master",
    ]);
    expect(new Set(NAV_SECTIONS.map((s) => s.key)).size).toBe(6);
  });

  it("puts every page in exactly one section", () => {
    for (const page of PAGES) expect(NAV_SECTIONS.filter((s) => inSection(page, s)).map((s) => s.key), page).toHaveLength(1);
  });

  it("keeps each section's entry page and tabs inside it", () => {
    for (const s of NAV_SECTIONS) {
      expect(inSection(s.href, s), s.key).toBe(true);
      for (const t of s.tabs) expect(inSection(t.href, s), t.href).toBe(true);
      if (s.tabs.length) expect(s.tabs[0].href).toBe(s.href);
    }
  });

  it("highlights one tab per page", () => {
    const intake = NAV_SECTIONS.find((s) => s.key === "intake")!;
    const active = (path: string) => intake.tabs.filter((t) => tabActive(path, t)).map((t) => t.label);
    expect(active("/uploads")).toEqual(["Request Upload"]);
    expect(active("/uploads/history")).toEqual(["Upload History"]);
    expect(active("/uploads/history/abc")).toEqual(["Upload History"]);
  });
});
