import type { Metadata } from "next";
import Link from "next/link";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { DownloadRequestFormButton } from "@/components/requests/DownloadRequestFormButton";
import { RequestForm } from "@/components/requests/RequestForm";
import { EmptyState, PageHeader } from "@/components/ui/basics";
import { todayIso } from "@/lib/domain/dates";
import { formLookups } from "@/lib/server/lookups";

export const metadata: Metadata = { title: "Request Form" };
export const dynamic = "force-dynamic";

export default async function RequestFormPage() {
  const { colours, series, specs, stock } = await formLookups();
  return (
    <>
      <PageHeader
        title="Sampling Request Form"
        description="Enter a request received by phone or email. Salespersons use the Request Form (Excel) instead: download it here and share it; they fill it in, save it and email it back for upload."
        actions={<DownloadRequestFormButton />}
      />
      <SectionTabs section="intake" />
      {colours.length === 0 ? (
        <div className="card">
          <EmptyState
            title="The colour master is empty"
            description="Import the colour master sheet first, so colours can be selected."
            action={
              <Link href="/colours" className="btn-primary">
                Go to Colour Master
              </Link>
            }
          />
        </div>
      ) : (
        <RequestForm colours={colours} series={series} specs={specs} stock={stock} today={todayIso()} />
      )}
    </>
  );
}
