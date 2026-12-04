import type { Metadata } from "next";
import { StockEntryForm } from "@/components/inventory/StockEntryForm";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { StockTabs } from "@/components/inventory/StockTabs";
import { StockUpload } from "@/components/inventory/StockUpload";
import { PageHeader } from "@/components/ui/basics";
import { todayIso } from "@/lib/domain/dates";
import { formLookups } from "@/lib/server/lookups";

export const metadata: Metadata = { title: "Add / Adjust Stock" };
export const dynamic = "force-dynamic";

export default async function AddStockPage() {
  const { colours, series, specs, stock } = await formLookups();
  const today = todayIso();
  return (
    <>
      <PageHeader
        title="Add / Adjust Stock"
        description="Opening stock, new samples received, and corrections. New colours, sizes, thicknesses and finishes can be introduced here. Issues to customers are recorded from a request (Dispatch), not here."
      />
      <SectionTabs section="inventory" />
      <StockTabs
        manual={<StockEntryForm colours={colours} series={series} specs={specs} stock={stock} today={today} />}
        upload={<StockUpload colours={colours} today={today} />}
      />
    </>
  );
}
