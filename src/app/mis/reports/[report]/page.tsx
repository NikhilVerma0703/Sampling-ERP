import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MisFilterBar } from "@/components/mis/MisFilterBar";
import { MisTabs } from "@/components/mis/MisTabs";
import { ReportOptions } from "@/components/mis/ReportOptions";
import { ReportTable } from "@/components/mis/ReportTable";
import { PageHeader } from "@/components/ui/basics";
import { todayIso } from "@/lib/domain/dates";
import { describeFilters, misQuery, parseMisFilters } from "@/lib/domain/mis";
import { MIS_REPORTS, isReportKey, optionValue } from "@/lib/domain/mis-reports";
import { loadReport } from "@/lib/server/mis/reports";
import { filterNames, misLookups } from "@/lib/server/mis/scope";
import { param } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { report } = await params;
  return { title: isReportKey(report) ? MIS_REPORTS[report].title : "Report" };
}

export default async function ReportPage({ params, searchParams }: Props) {
  const [{ report }, sp] = await Promise.all([params, searchParams]);
  if (!isReportKey(report)) notFound();
  const meta = MIS_REPORTS[report];
  const f = parseMisFilters((k) => param(sp, k), todayIso());
  const opts = Object.fromEntries((meta.options ?? []).map((o) => [o.key, optionValue(meta, o.key, param(sp, o.key))]));
  const [data, lookups, names] = await Promise.all([loadReport(report, f, opts), misLookups(), filterNames(f)]);

  const q = misQuery(f);
  for (const o of meta.options ?? []) if (opts[o.key] !== o.choices[0].value) q.set(o.key, opts[o.key]);
  const exportHref = `/api/mis/export/${report}?${q}`;

  return (
    <>
      <PageHeader
        title={meta.title}
        description={meta.description}
        breadcrumb={[{ href: `/mis${misQuery(f).toString() ? `?${misQuery(f)}` : ""}`, label: "Sampling MIS & Reports" }]}
      />
      <MisTabs />
      <MisFilterBar lookups={lookups} range={{ from: f.from, to: f.to }} description={describeFilters(f, names)} />

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
        {data.summary.map((s) => (
          <div key={s.label} className="card min-w-0 px-4 py-3">
            <div className="text-xs font-medium text-gray-500">{s.label}</div>
            <div className="mt-0.5 truncate text-lg font-semibold text-gray-900" title={s.value}>
              {s.value}
            </div>
            {s.hint && <div className="truncate text-xs text-gray-500" title={s.hint}>{s.hint}</div>}
          </div>
        ))}
      </div>

      {meta.options && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <ReportOptions options={meta.options} values={opts} />
        </div>
      )}

      <div className="mt-3">
        <ReportTable title={meta.title} columns={meta.columns} rows={data.rows} defaultSort={meta.defaultSort} exportHref={exportHref} />
      </div>
      {data.truncated && <p className="mt-2 text-sm text-amber-700">Showing the first 5,000 rows. Narrow the filters to see the rest.</p>}

      <details className="mt-4 text-xs text-gray-500">
        <summary className="cursor-pointer font-medium text-gray-600">How these figures are counted</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {meta.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </details>
    </>
  );
}
