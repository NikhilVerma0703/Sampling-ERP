"use client";

// Request Upload: choose file → preview every row → correct / exclude → confirm.
// Nothing is saved until "Import". The same validator runs here (instant
// feedback) and on the server (authority) — rows are never skipped silently:
// each row is either imported, or explicitly excluded by the In-charge.

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  FileUp,
  Pencil,
  RefreshCw,
  RotateCcw,
  Upload,
} from "lucide-react";
import { confirmUploadAction, previewUploadAction, recheckDuplicatesAction } from "@/app/actions/uploads";
import { AddColourDialog } from "@/components/colours/AddColourDialog";
import { ColourPicker } from "@/components/colours/ColourPicker";
import type { PickerColour } from "@/components/colours/colour-search";
import { DownloadRequestFormButton } from "@/components/requests/DownloadRequestFormButton";
import type { SpecLists } from "@/components/requests/RequestForm";
import { SpecSelect } from "@/components/requests/SpecSelect";
import { StockChip, StockOptionsPanel } from "@/components/stock/StockOptions";
import { StockAutoRefresh } from "@/components/stock/StockAutoRefresh";
import { useColourStock } from "@/components/stock/useColourStock";
import { Badge, Card } from "@/components/ui/basics";
import { ConfirmDialog } from "@/components/ui/Modal";
import { ColourMatcher } from "@/lib/domain/colours";
import { formatDateTime, formatDay, parseDateInput } from "@/lib/domain/dates";
import { validateRequestRows, type RowField, type RowInput, type RowResult, type SpecRef } from "@/lib/domain/request-rows";
import { analyseStock, comboKeyOf, countStates, type StockAnalysis } from "@/lib/domain/stock-options";
import type { UploadPreview } from "@/lib/server/uploads";
import { cn } from "@/lib/utils";

type Props = {
  colours: PickerColour[];
  series: { id: string; name: string }[];
  specRefs: SpecRef[];
  specs: SpecLists;
};

type Done = { uploadId: string; requestNos: string[]; lines: number };

export function UploadWorkbench({ colours: initialColours, series, specRefs, specs }: Props) {
  const [colours, setColours] = useState(initialColours);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<UploadPreview | null>(null);
  const [rows, setRows] = useState<RowInput[]>([]);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [ack, setAck] = useState<Set<string>>(new Set());
  const [dups, setDups] = useState<UploadPreview["duplicates"]>({});
  const [editing, setEditing] = useState<Set<number>>(new Set());
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [addColourFor, setAddColourFor] = useState<{ row: number; name: string } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [stockOpen, setStockOpen] = useState<Set<number>>(new Set());
  const [onlyShort, setOnlyShort] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const importingRef = useRef(false);

  const matcher = useMemo(() => new ColourMatcher(colours), [colours]);
  const result = useMemo(() => validateRequestRows(rows, excluded, { matcher, specs: specRefs }), [rows, excluded, matcher, specRefs]);
  const original = useMemo(() => new Map((preview?.rows ?? []).map((r) => [r.rowNumber, r])), [preview]);

  // ── Stock analysis: exact spec + every other stocked spec of the same colour ──
  const colourIds = useMemo(() => result.rows.flatMap((r) => (r.colour ? [r.colour.id] : [])), [result]);
  const stock = useColourStock(colourIds, { lines: [], checkedAt: "", colourIds: [] });
  const analyses = useMemo(() => {
    const map = new Map<number, StockAnalysis>();
    for (const r of result.rows) {
      if (r.excluded || !r.values) continue;
      const v = r.values;
      map.set(r.rowNumber, analyseStock({ colourId: v.colour.id, size: v.size, thickness: v.thickness, finish: v.finish, quantity: v.quantity }, stock.lines));
    }
    return map;
  }, [result, stock.lines]);
  /** The same exact combination asked for on several rows of this file. */
  const fileDemand = useMemo(() => {
    const map = new Map<string, { qty: number; rows: number }>();
    for (const r of result.rows) {
      if (r.excluded || !r.values) continue;
      const k = comboKeyOf(r.values.colour.id, r.values.size, r.values.thickness, r.values.finish);
      const cur = map.get(k) ?? { qty: 0, rows: 0 };
      map.set(k, { qty: cur.qty + r.values.quantity, rows: cur.rows + 1 });
    }
    return map;
  }, [result]);
  const stockCounts = useMemo(() => countStates(Array.from(analyses.values())), [analyses]);
  const isShort = (n: number) => (analyses.get(n)?.shortage ?? 0) > 0;

  const reset = () => {
    setFile(null);
    setPreview(null);
    setRows([]);
    setExcluded(new Set());
    setAck(new Set());
    setDups({});
    setEditing(new Set());
    setDone(null);
    setStockOpen(new Set());
    setOnlyShort(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const load = async (f: File) => {
    reset();
    setFile(f);
    setBusy(true);
    const fd = new FormData();
    fd.set("file", f);
    const res = await previewUploadAction(fd);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error, { duration: 10000 });
      setFile(null);
      return;
    }
    const first = validateRequestRows(res.data.rows, new Set(), { matcher, specs: specRefs });
    setPreview(res.data);
    // The server checked stock for every colour matched in the file (with or without stock).
    stock.seed({ lines: res.data.stock, checkedAt: res.data.stockCheckedAt, colourIds: first.rows.flatMap((r) => (r.colour ? [r.colour.id] : [])) });
    setRows(res.data.rows);
    setDups(res.data.duplicates);
    // Rows with errors open in edit mode straight away.
    setEditing(new Set(first.rows.filter((r) => r.errors.length).map((r) => r.rowNumber)));
  };

  const setField = (rowNumber: number, patch: Partial<RowInput>) =>
    setRows((list) => list.map((r) => (r.rowNumber === rowNumber ? { ...r, ...patch } : r)));
  const revert = (rowNumber: number) => {
    const o = original.get(rowNumber);
    if (o) setRows((list) => list.map((r) => (r.rowNumber === rowNumber ? o : r)));
  };
  const toggleExcluded = (n: number) =>
    setExcluded((s) => {
      const x = new Set(s);
      if (x.has(n)) x.delete(n);
      else x.add(n);
      return x;
    });

  /** Explicit, visible fill-down for rows where the salesperson wrote the details only once. */
  const fillDown = () => {
    let changed = 0;
    const next = [...rows];
    for (let i = 1; i < next.length; i++) {
      const prev = next[i - 1];
      const cur = { ...next[i] };
      let c = false;
      for (const k of ["requestDate", "customerName", "salesperson"] as const) {
        if (!cur[k].trim() && prev[k].trim()) {
          cur[k] = prev[k];
          c = true;
        }
      }
      if (c) {
        next[i] = cur;
        changed++;
      }
    }
    setRows(next);
    toast.success(changed ? `Filled request details on ${changed} row(s) from the row above. They are marked as corrected.` : "No blank request details to fill.");
  };

  const corrections = useMemo(() => {
    const out: Record<string, Partial<RowInput>> = {};
    for (const r of rows) {
      const o = original.get(r.rowNumber);
      if (!o) continue;
      const diff: Partial<RowInput> = {};
      for (const k of ["requestDate", "customerName", "salesperson", "colourText", "colourId", "size", "thickness", "finish", "quantity", "remarks"] as const) {
        if ((r[k] ?? null) !== (o[k] ?? null)) (diff as Record<string, unknown>)[k] = r[k] ?? null;
      }
      if (Object.keys(diff).length) out[String(r.rowNumber)] = diff;
    }
    return out;
  }, [rows, original]);
  const correctedRows = new Set(Object.keys(corrections).map(Number));

  const s = result.summary;
  const blocking = s.errorRows > 0;
  const unackedDups = Object.keys(dups).filter((k) => result.groups.some((g) => g.key === k) && !ack.has(k));

  const startImport = async () => {
    // Group keys can change after corrections — check duplicates again before confirming.
    setBusy(true);
    const res = await recheckDuplicatesAction(rows, Array.from(excluded));
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setDups(res.data);
    const pending = Object.keys(res.data).filter((k) => !ack.has(k));
    if (pending.length) {
      toast.warning("Some requests match requests already in the ERP. Tick “import anyway” on them or exclude their rows.");
      return;
    }
    setConfirmOpen(true);
  };

  const doImport = async () => {
    // The server also refuses a second import of the same file; this just keeps a double click from showing that error.
    if (!file || !preview || importingRef.current) return;
    importingRef.current = true;
    setBusy(true);
    const fd = new FormData();
    fd.set("file", file);
    fd.set(
      "payload",
      JSON.stringify({ expectedHash: preview.fileHash, corrections, excluded: Array.from(excluded), acknowledgedDuplicates: Array.from(ack) }),
    );
    const res = await confirmUploadAction(fd).finally(() => {
      importingRef.current = false;
    });
    setBusy(false);
    setConfirmOpen(false);
    if (!res.ok) return toast.error(res.error, { duration: 10000 });
    toast.success(res.message);
    setDone(res.data);
  };

  // ── Done screen ──
  if (done) {
    return (
      <Card>
        <div className="flex flex-col items-center py-8 text-center">
          <CheckCircle2 className="mb-3 h-12 w-12 text-emerald-500" />
          <div className="text-lg font-semibold text-gray-900">Upload imported</div>
          <p className="mt-1 text-sm text-gray-500">
            {done.requestNos.length} request(s) with {done.lines} colour line(s) were added to Request Management. Stock is not changed until samples are dispatched.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {done.requestNos.map((n) => (
              <Badge key={n} tone="brand">
                {n}
              </Badge>
            ))}
          </div>
          <div className="mt-6 flex gap-2">
            <Link href="/requests" className="btn-primary">
              Open Request Management
            </Link>
            <Link href={`/uploads/history/${done.uploadId}`} className="btn-secondary">
              Upload record
            </Link>
            <button type="button" className="btn-secondary" onClick={reset}>
              <Upload className="h-4 w-4" /> Upload another
            </button>
          </div>
        </div>
      </Card>
    );
  }

  // ── File chooser ──
  if (!preview) {
    return (
      <Card>
        <label
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-300 px-6 py-16 text-center transition hover:border-brand-400 hover:bg-brand-50/30",
            busy && "pointer-events-none opacity-60",
          )}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) load(f);
          }}
        >
          <FileUp className="mb-3 h-10 w-10 text-gray-400" />
          <span className="text-base font-medium text-gray-800">{busy ? `Reading ${file?.name}…` : "Drop the request Excel here, or click to choose"}</span>
          <span className="mt-1 text-sm text-gray-500">The standard Sampling Request Form (.xlsx). You will see every row before anything is saved.</span>
          <input ref={inputRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
        </label>
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-brand-100 bg-brand-50/60 px-4 py-3">
          <FileSpreadsheet className="h-5 w-5 shrink-0 text-brand" />
          <div className="min-w-[14rem] flex-1 text-sm">
            <div className="font-medium text-gray-900">Request Form (Excel)</div>
            <div className="text-gray-600">
              Share this Excel form with everyone who requests samples. They fill it in Excel (no ERP login needed), save it and email it to you; you upload it here. Download it again after adding colours, so its lists include them.
            </div>
          </div>
          <DownloadRequestFormButton />
        </div>
      </Card>
    );
  }

  // ── Preview ──
  const rowsByGroup = new Map<string, RowResult[]>();
  const orphan: RowResult[] = [];
  for (const r of result.rows) {
    if (r.groupKey) {
      const l = rowsByGroup.get(r.groupKey);
      if (l) l.push(r);
      else rowsByGroup.set(r.groupKey, [r]);
    } else orphan.push(r);
  }
  // Excluded rows have no group in the summary, but are still shown under their key.
  const groupsInOrder = Array.from(rowsByGroup.keys());

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-900">
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> {preview.fileName}
          </div>
          <div className="text-xs text-gray-500">
            Sheet “{preview.sheetName}” · {(preview.fileSize / 1024).toFixed(0)} KB
            {preview.blankRowsSkipped > 0 && ` · ${preview.blankRowsSkipped} empty row(s) between data ignored`}
            {preview.extraColumns.length > 0 && ` · extra columns not imported: ${preview.extraColumns.join(", ")}`}
          </div>
        </div>
        <Summary label="Requests" value={s.requestCount} />
        <Summary label="Colour lines" value={s.totalRows - s.excludedRows} />
        <Summary label="Colours" value={s.colourCount} />
        <Summary label="Valid" value={s.validRows} tone="green" />
        <Summary label="Need correction" value={s.errorRows} tone={s.errorRows ? "red" : "gray"} />
        <Summary label="Excluded" value={s.excludedRows} tone={s.excludedRows ? "amber" : "gray"} />
        <Summary label="Corrected" value={correctedRows.size} tone={correctedRows.size ? "blue" : "gray"} />
        <button type="button" className="btn-ghost btn-sm ml-auto" onClick={reset}>
          Choose another file
        </button>
      </div>

      {preview.alreadyImported && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            This exact file was already imported on {formatDay(new Date(preview.alreadyImported.at))} as {preview.alreadyImported.requestNos.join(", ")}. It can&apos;t be imported again.{" "}
            <Link href={`/uploads/history/${preview.alreadyImported.uploadId}`} className="underline">
              View that upload
            </Link>
          </div>
        </div>
      )}

      {analyses.size > 0 && <StockAutoRefresh onChange={() => void stock.refresh()} />}
      {analyses.size > 0 && (
        <div className="card flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
          <div>
            <div className="text-sm font-semibold text-gray-900">Stock check</div>
            <div className="text-[11px] text-gray-500">Exact specification vs live stock</div>
          </div>
          <StockCount label="Fully available" value={stockCounts.AVAILABLE} dot="bg-emerald-500" />
          <StockCount label="Partially available" value={stockCounts.PARTIAL} dot="bg-amber-500" />
          <StockCount label="Not Available" value={stockCounts.UNAVAILABLE - stockCounts.noStock} dot="bg-red-500" />
          <StockCount label="No Stock Available" value={stockCounts.noStock} dot="bg-red-700" />
          {stockCounts.shortageQty > 0 && (
            <div className="text-xs text-gray-600">
              <span className="font-semibold text-red-600">{stockCounts.shortageQty.toLocaleString("en-IN")} pcs short</span> in total
              {stockCounts.withAlternatives > 0 && (
                <span className="block font-semibold text-amber-800">
                  Alternative Samples Available for {stockCounts.withAlternatives} short line(s): same colour, other specifications
                </span>
              )}
            </div>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2 text-xs text-gray-500">
            {stock.checkedAt && <span>Live stock as of {formatDateTime(stock.checkedAt)}</span>}
            <button type="button" className="btn-ghost btn-sm" onClick={() => void stock.refresh()} disabled={stock.loading} title="Read the stock balances again">
              <RefreshCw className={cn("h-3.5 w-3.5", stock.loading && "animate-spin")} /> Refresh
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setStockOpen(stockOpen.size >= analyses.size ? new Set() : new Set(analyses.keys()))}
            >
              {stockOpen.size >= analyses.size ? "Collapse all" : "Show all stock options"}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Show only rows that need attention
        </label>
        {stockCounts.PARTIAL + stockCounts.UNAVAILABLE > 0 && (
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={onlyShort} onChange={(e) => setOnlyShort(e.target.checked)} /> Show only lines short of stock
          </label>
        )}
        {orphan.length > 0 && (
          <button type="button" className="btn-secondary btn-sm" onClick={fillDown}>
            <Copy className="h-3.5 w-3.5" /> Fill blank Date / Customer / Requested By from the row above
          </button>
        )}
      </div>

      {orphan.length > 0 && !onlyShort && (
        <GroupBlock
          title="Rows missing Request Date, Customer Name or Requested By"
          subtitle="These rows can't be assigned to a request until the details are filled."
          tone="red"
          collapsed={false}
          onToggle={() => {}}
        >
          {orphan.filter((r) => (!onlyProblems || r.errors.length || r.warnings.length) && !onlyShort).map((r) => renderRow(r))}
        </GroupBlock>
      )}

      {groupsInOrder.map((key) => {
        const list = rowsByGroup.get(key)!;
        const g = result.groups.find((x) => x.key === key);
        const first = list[0].input;
        const dup = dups[key];
        const problems = list.filter((r) => !r.excluded && r.errors.length).length;
        const visible = list.filter(
          (r) => (!onlyProblems || r.errors.length || r.warnings.length || (dup && !ack.has(key))) && (!onlyShort || isShort(r.rowNumber)),
        );
        if ((onlyProblems || onlyShort) && visible.length === 0) return null;
        const shortLines = list.filter((r) => isShort(r.rowNumber)).length;
        return (
          <GroupBlock
            key={key}
            collapsed={collapsed.has(key)}
            onToggle={() =>
              setCollapsed((c) => {
                const n = new Set(c);
                if (n.has(key)) n.delete(key);
                else n.add(key);
                return n;
              })
            }
            tone={problems ? "red" : dup && !ack.has(key) ? "amber" : "green"}
            title={
              <>
                {first.customerName} <span className="font-normal text-gray-500">· {first.salesperson} · {formatDay(parseDateInput(first.requestDate) ?? undefined)}</span>
              </>
            }
            subtitle={
              <>
                {g ? `${g.rowNumbers.length} line(s) · ${g.totalQty.toLocaleString("en-IN")} pcs` : "All rows excluded"}
                {problems > 0 && <span className="ml-2 text-red-600">{problems} row(s) need correction</span>}
                {shortLines > 0 && <span className="ml-2 text-amber-700">{shortLines} line(s) short of stock</span>}
                {g?.remarks && (
                  <span className="mt-0.5 block text-gray-600" title={g.remarks}>
                    Request Remarks: {g.remarks}
                  </span>
                )}
              </>
            }
            extra={
              dup && g ? (
                <label className="flex items-center gap-2 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800 ring-1 ring-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Same as{" "}
                  <Link href={`/requests/${dup.id}`} className="font-semibold underline" target="_blank">
                    {dup.requestNo}
                  </Link>
                  <input
                    type="checkbox"
                    checked={ack.has(key)}
                    onChange={(e) =>
                      setAck((a) => {
                        const n = new Set(a);
                        if (e.target.checked) n.add(key);
                        else n.delete(key);
                        return n;
                      })
                    }
                  />
                  import anyway
                </label>
              ) : null
            }
          >
            {visible.map((r) => renderRow(r))}
          </GroupBlock>
        );
      })}

      <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        <span className="mr-auto text-sm">
          {preview.alreadyImported ? (
            <span className="text-red-600">Already imported — cannot import again.</span>
          ) : blocking ? (
            <span className="text-red-600">
              {s.errorRows} row(s) need correction. Fix them or exclude them to continue.
            </span>
          ) : unackedDups.length ? (
            <span className="text-amber-700">{unackedDups.length} request(s) look like duplicates — confirm or exclude them.</span>
          ) : (
            <span className="text-emerald-700">
              Ready: {s.requestCount} request(s), {s.totalRows - s.excludedRows} line(s){s.excludedRows ? `, ${s.excludedRows} excluded` : ""}.
            </span>
          )}
        </span>
        <button
          type="button"
          className="btn-primary"
          disabled={busy || blocking || !!preview.alreadyImported || s.requestCount === 0 || unackedDups.length > 0}
          onClick={startImport}
        >
          <Upload className="h-4 w-4" /> {busy ? "Checking…" : `Import ${s.requestCount} request(s)`}
        </button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={doImport}
        busy={busy}
        title="Import these requests?"
        confirmLabel="Import"
        message={
          <div className="space-y-2">
            <p>
              <b>{s.requestCount}</b> request(s) with <b>{s.totalRows - s.excludedRows}</b> colour line(s) will be added to Request Management. Their Live Status stays blank until you set it.
            </p>
            {s.excludedRows > 0 && <p>{s.excludedRows} excluded row(s) will be recorded in the upload history but not imported.</p>}
            {correctedRows.size > 0 && <p>{correctedRows.size} corrected row(s) — the original values are kept in the upload history.</p>}
            {stockCounts.PARTIAL + stockCounts.UNAVAILABLE > 0 && (
              <p className="text-amber-800">
                {stockCounts.PARTIAL + stockCounts.UNAVAILABLE} line(s) are short of stock ({stockCounts.shortageQty.toLocaleString("en-IN")} pcs). They are imported exactly as requested — no
                alternative specification is substituted.
              </p>
            )}
            <p className="text-gray-500">Stock is not deducted on import. It is deducted only when you record a dispatch.</p>
          </div>
        }
      />
      <AddColourDialog
        open={!!addColourFor}
        initialName={addColourFor?.name}
        onClose={() => setAddColourFor(null)}
        series={series}
        onAdded={(c) => {
          setColours((l) => [...l, c]);
          if (addColourFor) setField(addColourFor.row, { colourId: c.id });
        }}
      />
    </div>
  );

  function renderRow(r: RowResult) {
    const isEditing = editing.has(r.rowNumber);
    const err = (f: RowField) => r.errors.find((e) => e.field === f)?.message;
    const warn = (f: RowField) => r.warnings.find((e) => e.field === f)?.message;
    const corrected = correctedRows.has(r.rowNumber);
    const o = original.get(r.rowNumber);
    const rowErr = r.errors.filter((e) => e.field === "row");
    const stockA = analyses.get(r.rowNumber);
    return (
      <div
        key={r.rowNumber}
        className={cn(
          "grid grid-cols-[3.25rem_minmax(0,1fr)] gap-2 border-t border-gray-100 px-3 py-2 text-sm",
          r.excluded ? "bg-gray-50 text-gray-400" : r.errors.length ? "bg-red-50/50" : r.warnings.length ? "bg-amber-50/30" : "",
        )}
      >
        <div className="flex flex-col items-start gap-1 pt-1">
          <span className="font-mono text-xs text-gray-500">R{r.rowNumber}</span>
          {corrected && <Badge tone="blue" className="px-1.5 text-[10px]">edited</Badge>}
        </div>
        <div className="min-w-0">
          {isEditing && !r.excluded ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[8.5rem_minmax(9rem,1fr)_minmax(8rem,0.8fr)_minmax(14rem,1.6fr)_7rem_6.5rem_7rem_5rem]">
              <Cell label="Date" error={err("requestDate")}>
                <input
                  type="date"
                  className="input input-sm"
                  aria-invalid={!!err("requestDate")}
                  value={parseDateInput(r.input.requestDate) ?? ""}
                  onChange={(e) => setField(r.rowNumber, { requestDate: e.target.value })}
                />
                {!parseDateInput(r.input.requestDate) && r.input.requestDate && <div className="mt-0.5 text-[11px] text-gray-500">Sheet: “{r.input.requestDate}”</div>}
              </Cell>
              <Cell label="Customer" error={err("customerName")}>
                <input className="input input-sm" aria-invalid={!!err("customerName")} value={r.input.customerName} onChange={(e) => setField(r.rowNumber, { customerName: e.target.value })} />
              </Cell>
              <Cell label="Requested By" error={err("salesperson")}>
                <input className="input input-sm" aria-invalid={!!err("salesperson")} value={r.input.salesperson} onChange={(e) => setField(r.rowNumber, { salesperson: e.target.value })} />
              </Cell>
              <Cell label="Colour" error={err("colour")} warning={warn("colour")}>
                <ColourPicker
                  colours={colours}
                  value={r.colour?.id ?? null}
                  invalid={!!err("colour")}
                  suggestions={r.colourSuggestions as PickerColour[]}
                  onChange={(id) => setField(r.rowNumber, { colourId: id })}
                  onAddNew={(name) => setAddColourFor({ row: r.rowNumber, name: name || (o?.colourText.split("|")[0].trim() ?? "") })}
                />
                {o?.colourText && <div className="mt-0.5 truncate text-[11px] text-gray-500">Sheet: “{o.colourText}”</div>}
                {!r.colour && r.colourSuggestions && r.colourSuggestions.length > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
                    <span className="text-amber-700">Did you mean:</span>
                    {(r.colourSuggestions as PickerColour[]).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-amber-800 hover:bg-amber-100"
                        onClick={() => setField(r.rowNumber, { colourId: s.id })}
                      >
                        {s.name}
                        <span className="text-amber-600"> · {s.seriesName}{s.code ? ` ${s.code}` : ""}</span>
                      </button>
                    ))}
                  </div>
                )}
              </Cell>
              <Cell label="Size" error={err("size")} warning={warn("size")}>
                <SpecSelect options={specs.sizes} value={r.values?.size.value ?? r.input.size} onChange={(v) => setField(r.rowNumber, { size: v })} invalid={!!err("size")} placeholder="Size" />
              </Cell>
              <Cell label="Thickness" error={err("thickness")} warning={warn("thickness")}>
                <SpecSelect options={specs.thicknesses} value={r.values?.thickness.value ?? r.input.thickness} onChange={(v) => setField(r.rowNumber, { thickness: v })} invalid={!!err("thickness")} placeholder="Thickness" />
              </Cell>
              <Cell label="Finish" error={err("finish")} warning={warn("finish")}>
                <SpecSelect options={specs.finishes} value={r.values?.finish.value ?? r.input.finish} onChange={(v) => setField(r.rowNumber, { finish: v })} invalid={!!err("finish")} placeholder="Finish" />
              </Cell>
              <Cell label="Qty" error={err("quantity")}>
                <input className="input input-sm text-right" inputMode="numeric" aria-invalid={!!err("quantity")} value={r.input.quantity} onChange={(e) => setField(r.rowNumber, { quantity: e.target.value })} />
              </Cell>
              <Cell label="Remarks" error={err("remarks")} className="col-span-full">
                <input className="input input-sm" value={r.input.remarks} onChange={(e) => setField(r.rowNumber, { remarks: e.target.value })} />
              </Cell>
            </div>
          ) : (
            <div className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(14rem,1.6fr)_6rem_6rem_6rem_5rem_minmax(8rem,1fr)]">
              <div className="min-w-0">
                <div className={cn("truncate font-medium", r.excluded ? "line-through" : "text-gray-900")}>
                  {r.colour ? r.colour.name : r.input.colourText || "—"}
                  {r.colour && (
                    <span className="ml-1.5 text-xs font-normal text-gray-500">
                      {r.colour.seriesName}
                      {r.colour.code ? ` · ${r.colour.code}` : ""}
                    </span>
                  )}
                </div>
              </div>
              <div>{r.values?.size.value ?? r.input.size}</div>
              <div>{r.values?.thickness.value ?? r.input.thickness}</div>
              <div>{r.values?.finish.value ?? r.input.finish}</div>
              <div className="text-right tabular-nums font-medium">{r.input.quantity}</div>
              <div className="truncate text-xs text-gray-500">{r.input.remarks}</div>
            </div>
          )}
          {(rowErr.length > 0 || (!isEditing && (r.errors.length > 0 || r.warnings.length > 0))) && !r.excluded && (
            <div className="mt-1 space-y-0.5 text-xs">
              {(isEditing ? rowErr : r.errors).map((e) => (
                <div key={e.message} className="text-red-600">
                  {e.message}
                </div>
              ))}
              {!isEditing &&
                r.warnings.map((w) => (
                  <div key={w.message} className="text-amber-700">
                    {w.message}
                  </div>
                ))}
            </div>
          )}
          {stockA && r.values && (
            <div className="mt-1">
              <StockChip
                analysis={stockA}
                open={stockOpen.has(r.rowNumber)}
                loading={!stock.isLoaded(r.values.colour.id)}
                onToggle={() =>
                  setStockOpen((s) => {
                    const n = new Set(s);
                    if (n.has(r.rowNumber)) n.delete(r.rowNumber);
                    else n.add(r.rowNumber);
                    return n;
                  })
                }
              />
              {stockOpen.has(r.rowNumber) && (
                <StockOptionsPanel
                  className="mt-1.5"
                  analysis={stockA}
                  fileDemand={fileDemand.get(comboKeyOf(r.values.colour.id, r.values.size, r.values.thickness, r.values.finish))}
                  req={{
                    colourName: r.values.colour.name,
                    seriesName: r.values.colour.seriesName,
                    colourCode: r.values.colour.code,
                    size: r.values.size.value,
                    thickness: r.values.thickness.value,
                    finish: r.values.finish.value,
                    requested: r.values.quantity,
                  }}
                />
              )}
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap gap-3 text-xs">
            {!r.excluded && (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-brand hover:underline"
                onClick={() =>
                  setEditing((s) => {
                    const n = new Set(s);
                    if (n.has(r.rowNumber)) n.delete(r.rowNumber);
                    else n.add(r.rowNumber);
                    return n;
                  })
                }
              >
                <Pencil className="h-3 w-3" /> {isEditing ? "Done" : "Correct"}
              </button>
            )}
            {corrected && (
              <button type="button" className="inline-flex items-center gap-1 text-gray-600 hover:underline" onClick={() => revert(r.rowNumber)}>
                <RotateCcw className="h-3 w-3" /> Revert to sheet values
              </button>
            )}
            <label className="inline-flex items-center gap-1 text-gray-600">
              <input type="checkbox" checked={r.excluded} onChange={() => toggleExcluded(r.rowNumber)} /> Exclude from import
            </label>
          </div>
        </div>
      </div>
    );
  }
}

function Summary({ label, value, tone = "gray" }: { label: string; value: number; tone?: "gray" | "green" | "red" | "amber" | "blue" }) {
  const color = { gray: "text-gray-900", green: "text-emerald-700", red: "text-red-600", amber: "text-amber-700", blue: "text-sky-700" }[tone];
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-gray-500">{label}</div>
      <div className={cn("text-lg font-semibold tabular-nums", color)}>{value}</div>
    </div>
  );
}

function StockCount({ label, value, dot }: { label: string; value: number; dot: string }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-gray-500">
        <span className={cn("h-2 w-2 rounded-full", dot)} />
        {label}
      </div>
      <div className="text-lg font-semibold tabular-nums text-gray-900">{value}</div>
    </div>
  );
}

function Cell({ label, error, warning, children, className }: { label: string; error?: string; warning?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400">{label}</div>
      {children}
      {error && <div className="mt-0.5 text-[11px] text-red-600">{error}</div>}
      {!error && warning && <div className="mt-0.5 text-[11px] text-amber-700">{warning}</div>}
    </div>
  );
}

function GroupBlock({
  title,
  subtitle,
  extra,
  tone,
  children,
  collapsed,
  onToggle,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  extra?: React.ReactNode;
  tone: "red" | "amber" | "green";
  children: React.ReactNode;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const bar = { red: "bg-red-500", amber: "bg-amber-500", green: "bg-emerald-500" }[tone];
  return (
    <div className="card overflow-visible">
      <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
        <span className={cn("h-8 w-1 rounded-full", bar)} />
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {collapsed ? <ChevronRight className="h-4 w-4 text-gray-400" /> : <ChevronDown className="h-4 w-4 text-gray-400" />}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-gray-900">{title}</span>
            {subtitle && <span className="block text-xs text-gray-500">{subtitle}</span>}
          </span>
        </button>
        {extra}
      </div>
      {!collapsed && <div>{children}</div>}
    </div>
  );
}
