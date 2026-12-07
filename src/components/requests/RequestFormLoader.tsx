// The Request Form with everything it needs (colours, series, spec lists, live stock and the
// salesperson names already used), or a pointer to the Colour Master while it is empty.
// Used by Request Intake → Request Form and by Request Management → Add Manual Request,
// so both enter requests the same way.

import Link from "next/link";
import { EmptyState } from "@/components/ui/basics";
import { todayIso } from "@/lib/domain/dates";
import { formLookups } from "@/lib/server/lookups";
import { listSalespersons } from "@/lib/server/requests";
import { RequestForm, type AfterSave } from "./RequestForm";

export async function RequestFormLoader({ afterSave = "stay" }: { afterSave?: AfterSave }) {
  const [{ colours, series, specs, stock }, salespersons] = await Promise.all([formLookups(), listSalespersons()]);
  if (colours.length === 0) {
    return (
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
    );
  }
  return <RequestForm colours={colours} series={series} specs={specs} stock={stock} salespersons={salespersons} today={todayIso()} afterSave={afterSave} />;
}
