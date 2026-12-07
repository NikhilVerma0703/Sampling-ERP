import type { Metadata } from "next";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { DownloadRequestFormButton } from "@/components/requests/DownloadRequestFormButton";
import { RequestFormLoader } from "@/components/requests/RequestFormLoader";
import { PageHeader } from "@/components/ui/basics";

export const metadata: Metadata = { title: "Request Form" };
export const dynamic = "force-dynamic";

export default function RequestFormPage() {
  return (
    <>
      <PageHeader
        title="Sampling Request Form"
        description="Enter a request received by phone or email. Salespersons use the Request Form (Excel) instead: download it here and share it; they fill it in, save it and email it back for upload."
        actions={<DownloadRequestFormButton />}
      />
      <SectionTabs section="intake" />
      <RequestFormLoader />
    </>
  );
}
