import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, PageHeader, StatCard } from "@/components/ui/basics";
import { formatDateTime } from "@/lib/domain/dates";
import type { RowInput } from "@/lib/domain/request-rows";
import { getUpload } from "@/lib/server/uploads";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Upload record" };
export const dynamic = "force-dynamic";

type SnapshotRow = {
  rowNumber: number;
  original?: RowInput;
  corrected: RowInput | null;
  excluded: boolean;
  requestNo: string | null;
  colour: { name: string; code: string | null; series: string } | null;
};

const FIELDS: [keyof RowInput, string][] = [
  ["requestDate", "Date"],
  ["customerName", "Customer"],
  ["salesperson", "Requested By"],
  ["colourText", "Colour"],
  ["size", "Size"],
  ["thickness", "Thickness"],
  ["finish", "Finish"],
  ["quantity", "Qty"],
  ["remarks", "Remarks"],
];

export default async function UploadRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await getUpload(id);
  if (!u) notFound();
  const rows = (u.rowsSnapshot as unknown as SnapshotRow[]) ?? [];
  return (
    <>
      <PageHeader title={u.fileName} breadcrumb={[{ href: "/uploads/history", label: "Upload History" }]} description={`Imported ${formatDateTime(u.createdAt)} · sheet “${u.sheetName}”`} />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Rows in file" value={u.totalRows} />
        <StatCard label="Imported" value={u.importedRows} tone="green" />
        <StatCard label="Corrected" value={u.correctedRows} tone="blue" />
        <StatCard label="Excluded" value={u.excludedRows} tone="amber" />
        <StatCard label="Requests" value={u.requestCount} />
      </div>
      <Card title="Requests created" className="mb-5">
        <div className="flex flex-wrap gap-2">
          {u.requests.map((r) => (
            <Link key={r.id} href={`/requests/${r.id}`} className="rounded-lg border border-gray-200 px-3 py-2 text-sm hover:border-brand-300 hover:bg-brand-50/40">
              <div className="font-semibold text-brand">{r.requestNo}</div>
              <div className="text-xs text-gray-500">
                {r.customerName} · {r.salesperson} · {r._count.items} line(s)
              </div>
            </Link>
          ))}
        </div>
      </Card>
      <Card title="Rows as received (with corrections)" bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-100 text-sm">
            <thead>
              <tr>
                <th className="th">Row</th>
                {FIELDS.map(([, l]) => (
                  <th key={l} className="th">
                    {l}
                  </th>
                ))}
                <th className="th">Matched colour</th>
                <th className="th">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => (
                <tr key={r.rowNumber} className={cn(r.excluded && "bg-gray-50 text-gray-400")}>
                  <td className="td font-mono text-xs">{r.rowNumber}</td>
                  {FIELDS.map(([k]) => {
                    const o = String(r.original?.[k] ?? "");
                    const c = r.corrected ? String(r.corrected[k] ?? "") : o;
                    const changed = r.corrected && c !== o && k !== "colourText";
                    return (
                      <td key={k} className="td text-xs">
                        {changed ? (
                          <>
                            <span className="text-gray-400 line-through">{o || "∅"}</span> <span className="font-medium text-sky-700">{c}</span>
                          </>
                        ) : (
                          o
                        )}
                      </td>
                    );
                  })}
                  <td className="td text-xs">{r.colour ? `${r.colour.name} · ${r.colour.series}${r.colour.code ? ` · ${r.colour.code}` : ""}` : "—"}</td>
                  <td className="td">{r.excluded ? <Badge tone="amber">Excluded</Badge> : r.requestNo ? <Badge tone="green">{r.requestNo}</Badge> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
