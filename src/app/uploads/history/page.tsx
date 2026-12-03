import type { Metadata } from "next";
import Link from "next/link";
import { Upload } from "lucide-react";
import { Badge, EmptyState, PageHeader } from "@/components/ui/basics";
import { Pagination } from "@/components/ui/ListControls";
import { formatDateTime } from "@/lib/domain/dates";
import { listUploads } from "@/lib/server/uploads";
import { intParam } from "@/lib/utils";

export const metadata: Metadata = { title: "Upload History" };
export const dynamic = "force-dynamic";

export default async function UploadHistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const data = await listUploads(intParam(sp, "page", 1), intParam(sp, "pageSize", 25));
  return (
    <>
      <PageHeader
        title="Upload History"
        breadcrumb={[{ href: "/uploads", label: "Request Upload" }]}
        description="Every imported request file, with its original rows, corrections and exclusions."
        actions={
          <Link href="/uploads" className="btn-primary">
            <Upload className="h-4 w-4" /> New upload
          </Link>
        }
      />
      <div className="card overflow-hidden">
        {data.rows.length === 0 ? (
          <EmptyState title="No uploads yet" description="Imported request files will be listed here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-100">
              <thead>
                <tr>
                  <th className="th">Uploaded</th>
                  <th className="th">File</th>
                  <th className="th text-right">Rows</th>
                  <th className="th text-right">Imported</th>
                  <th className="th text-right">Corrected</th>
                  <th className="th text-right">Excluded</th>
                  <th className="th">Requests</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {data.rows.map((u) => (
                  <tr key={u.id} className="hover:bg-gray-50/70">
                    <td className="td whitespace-nowrap">
                      <Link href={`/uploads/history/${u.id}`} className="text-brand hover:underline">
                        {formatDateTime(u.createdAt)}
                      </Link>
                    </td>
                    <td className="td">
                      <div className="font-medium">{u.fileName}</div>
                      <div className="text-xs text-gray-400">{(u.fileSize / 1024).toFixed(0)} KB · sheet {u.sheetName}</div>
                    </td>
                    <td className="td num">{u.totalRows}</td>
                    <td className="td num">{u.importedRows}</td>
                    <td className="td num">{u.correctedRows || "—"}</td>
                    <td className="td num">{u.excludedRows || "—"}</td>
                    <td className="td">
                      <div className="flex flex-wrap gap-1">
                        {u.requests.map((r) => (
                          <Link key={r.id} href={`/requests/${r.id}`}>
                            <Badge tone="brand">{r.requestNo}</Badge>
                          </Link>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} />
      </div>
    </>
  );
}
