import type { Metadata } from "next";
import Link from "next/link";
import { FileUp, Plus } from "lucide-react";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { RequestsTable } from "@/components/requests/RequestsTable";
import { StockAutoRefresh } from "@/components/stock/StockAutoRefresh";
import { PageHeader } from "@/components/ui/basics";
import { ExportButtons } from "@/components/ui/ExportButtons";
import { listRequests, listSalespersons } from "@/lib/server/requests";
import { requestsVersion } from "@/lib/server/stock-version";
import { requestParams } from "@/lib/request-params";
import { intParam, param } from "@/lib/utils";

export const metadata: Metadata = { title: "Request Management" };
export const dynamic = "force-dynamic";

export default async function RequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const base = requestParams((k) => param(sp, k));
  // Read before the list itself: a change landing in between then causes one extra refresh, never a missed one.
  const version = await requestsVersion();
  const [data, salespersons] = await Promise.all([
    listRequests({ ...base, page: intParam(sp, "page", 1), pageSize: intParam(sp, "pageSize", 25) }),
    listSalespersons(),
  ]);
  const exportQs = new URLSearchParams(Object.entries(base).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])).toString();
  return (
    <>
      <PageHeader
        title="Request Management"
        description="All sample requests in one list, from Excel uploads and manual entry, newest first: S.No 1 is the request received last. Expand a request to see its colour lines (1.1, 1.2 …) with requested, issued, available and shortage. Live Status, Mode of Transport and Remarks stay blank until you set them."
        actions={
          <>
            <ExportButtons href={`/api/export/requests?${exportQs}`} />
            <Link href="/uploads" className="btn-secondary">
              <FileUp className="h-4 w-4" /> Upload Excel
            </Link>
            <Link href="/requests/new" className="btn-primary" title="Enter a request received verbally, by phone or on WhatsApp">
              <Plus className="h-4 w-4" /> Add Manual Request
            </Link>
          </>
        }
      />
      <SectionTabs section="requests" />
      <StockAutoRefresh version={version} url="/api/requests/version" />
      <RequestsTable rows={data.rows} total={data.total} page={data.page} pageSize={data.pageSize} salespersons={salespersons} stockLines={data.stockLines} />
    </>
  );
}
