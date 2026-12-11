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
        description="Enter a request received by phone or email. Or use the Request Form (Excel): download it here and share it; it is filled in, saved and emailed back for upload."
        actions={<DownloadRequestFormButton />}
      />
      <SectionTabs section="intake" />
      <RequestFormLoader />
    </>
  );
}
