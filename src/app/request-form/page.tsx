import type { Metadata } from "next";
import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { SectionTabs } from "@/components/layout/SectionTabs";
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
        description="Enter a request received by phone or email, or prepare a filled Excel form. Salespersons use the downloadable Excel template — the same structure, one row per colour and specification."
        actions={
          <a href="/api/templates/request" className="btn-secondary">
            <FileSpreadsheet className="h-4 w-4" /> Excel template
          </a>
        }
      />
      <SectionTabs section="requests" />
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
