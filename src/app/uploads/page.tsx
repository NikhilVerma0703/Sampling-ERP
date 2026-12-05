import type { Metadata } from "next";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { DownloadRequestFormButton } from "@/components/requests/DownloadRequestFormButton";
import { UploadWorkbench } from "@/components/uploads/UploadWorkbench";
import { PageHeader } from "@/components/ui/basics";
import { listColours, listSeries } from "@/lib/server/colours";
import { specLists } from "@/lib/server/lookups";
import { listSpecOptions, toSpecRefs } from "@/lib/server/specs";

export const metadata: Metadata = { title: "Request Upload" };
export const dynamic = "force-dynamic";

export default async function UploadPage() {
  const [colours, series, specOptions, specs] = await Promise.all([listColours(), listSeries(), listSpecOptions(), specLists()]);
  return (
    <>
      <PageHeader
        title="Request Upload"
        description="Upload the Excel request forms received from salespersons. Every row is checked against the colour master and shown here before import. One request per Date + Customer + Salesperson; one line per colour and specification."
        actions={<DownloadRequestFormButton />}
      />
      <SectionTabs section="intake" />
      <UploadWorkbench colours={colours} series={series} specRefs={toSpecRefs(specOptions)} specs={specs} />
    </>
  );
}
