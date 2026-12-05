import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileUp, Plus } from "lucide-react";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { RequestsTable } from "@/components/requests/RequestsTable";
import { PageHeader } from "@/components/ui/basics";
import { listRequests, listSalespersons } from "@/lib/server/requests";
import { requestParams } from "@/lib/request-params";
import { intParam, param } from "@/lib/utils";

export const metadata: Metadata = { title: "Request Management" };
export const dynamic = "force-dynamic";

export default async function RequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const base = requestParams((k) => param(sp, k));
  const [data, salespersons] = await Promise.all([
    listRequests({ ...base, page: intParam(sp, "page", 1), pageSize: intParam(sp, "pageSize", 25) }),
    listSalespersons(),
  ]);
  const exportQs = new URLSearchParams(Object.entries(base).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])).toString();
  return (
    <>
      <PageHeader
        title="Request Management"
        description="All sample requests, latest first: from Excel uploads and from the Request Form, in one list. Expand a request to see its colour lines (1.1, 1.2 …) with requested, issued, available and shortage. Live Status, Mode of Transport and Remarks stay blank until you set them."
        actions={
          <>
            <a href={`/api/export/requests?${exportQs}`} className="btn-secondary">
              <Download className="h-4 w-4" /> Export Excel
            </a>
            <Link href="/uploads" className="btn-secondary">
              <FileUp className="h-4 w-4" /> Upload Excel
            </Link>
            <Link href="/request-form" className="btn-primary">
              <Plus className="h-4 w-4" /> New request
            </Link>
          </>
        }
      />
      <SectionTabs section="requests" />
      <RequestsTable rows={data.rows} total={data.total} page={data.page} pageSize={data.pageSize} salespersons={salespersons} />
    </>
  );
}
