"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { format, parseISO } from "date-fns";

export function RequestsChart({ data }: { data: { week: string; requests: number }[] }) {
  if (data.length === 0) return <div className="grid h-56 place-items-center text-sm text-gray-400">No requests in the last 8 weeks</div>;
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
          <XAxis dataKey="week" tickFormatter={(w) => format(parseISO(w), "dd MMM")} tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} />
          <Tooltip labelFormatter={(w) => `Week of ${format(parseISO(String(w)), "dd MMM yyyy")}`} formatter={(v) => [v, "Requests"]} cursor={{ fill: "#eef5f7" }} />
          <Bar dataKey="requests" fill="#1f6d80" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
