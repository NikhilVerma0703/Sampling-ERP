import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { KpiCards } from "@/components/mis/KpiCards";
import { MisFilterBar } from "@/components/mis/MisFilterBar";
import { MisTabs } from "@/components/mis/MisTabs";
import { SalespersonChart, StatusDistribution, TopColoursChart, TrendChart } from "@/components/mis/charts";
import { PageHeader } from "@/components/ui/basics";
import { todayIso } from "@/lib/domain/dates";
import { describeFilters, misQuery, parseMisFilters, type Granularity } from "@/lib/domain/mis";
import { MIS_REPORTS, REPORT_KEYS } from "@/lib/domain/mis-reports";
import { getMisDashboard } from "@/lib/server/mis/dashboard";
import { filterNames, misLookups } from "@/lib/server/mis/scope";
import { param } from "@/lib/utils";

export const metadata: Metadata = { title: "Sampling MIS & Reports" };
export const dynamic = "force-dynamic";

export default async function MisPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const f = parseMisFilters((k) => param(sp, k), todayIso());
  const g = param(sp, "g");
  const granularity = g === "day" || g === "week" || g === "month" ? (g as Granularity) : null;
  const [d, lookups, names] = await Promise.all([getMisDashboard(f, granularity), misLookups(), filterNames(f)]);
  const qs = misQuery(f).toString();
  const reportHref = (k: string) => `/mis/reports/${k}${qs ? `?${qs}` : ""}`;

  return (
    <>
      <PageHeader title="Sampling MIS & Reports" description="Sample demand, issue and stock at a glance, from live request, dispatch and stock records. Every figure follows the filters below." />
      <MisTabs />
      <MisFilterBar lookups={lookups} range={{ from: f.from, to: f.to }} description={describeFilters(f, names)} />

      <div className="mt-4">
        <KpiCards totals={d.totals} stock={d.stock} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <TrendChart points={d.trend.points} granularity={d.trend.granularity} adjusted={d.trend.adjusted} />
        <TopColoursChart colours={d.topColours} reportHref={reportHref("colours")} />
        <SalespersonChart people={d.salespersons} reportHref={reportHref("salespersons")} />
        <StatusDistribution statuses={d.statuses} />
      </div>

      <section className="mt-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-900">Analytical reports</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {REPORT_KEYS.map((k) => (
            <Link key={k} href={reportHref(k)} className="card group flex flex-col p-4 transition hover:border-brand-200 hover:shadow-md">
              <span className="flex items-center justify-between text-sm font-semibold text-gray-900 group-hover:text-brand">
                {MIS_REPORTS[k].title}
                <ArrowRight className="h-4 w-4 shrink-0 text-gray-300 group-hover:text-brand" />
              </span>
              <span className="mt-1 text-xs text-gray-500">{MIS_REPORTS[k].description}</span>
            </Link>
          ))}
        </div>
      </section>

      <p className="mt-4 text-xs text-gray-400">
        Request figures are counted by request date: what was issued against a request counts with that request. Pending is what is still to issue on open (Pending / Other)
        requests. Stock is on hand now.
      </p>
    </>
  );
}
