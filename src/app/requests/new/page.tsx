import type { Metadata } from "next";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { RequestFormLoader } from "@/components/requests/RequestFormLoader";
import { PageHeader } from "@/components/ui/basics";

export const metadata: Metadata = { title: "Add Manual Request" };
export const dynamic = "force-dynamic";

// Add Manual Request (Request Management → All Requests): for requirements passed on verbally,
// by phone or on WhatsApp instead of the Excel Request Form. It saves through the same service
// as an Excel upload: same tables, checks, Request ID series and stock availability.
export default function NewRequestPage() {
  return (
    <>
      <PageHeader
        title="Add Manual Request"
        breadcrumb={[{ href: "/requests", label: "Request Management" }]}
        description="For a requirement passed on verbally, by phone or on WhatsApp. It gets the next Request ID and is saved exactly like an uploaded Excel request, at the top of All Requests. Live Status, Mode of Transport and Remarks are set there afterwards, as for any request."
      />
      <SectionTabs section="requests" />
      <RequestFormLoader afterSave="list" />
    </>
  );
}
