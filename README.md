# Sampling ERP

Sample management for a quartz / slabs / tiles business: sample stock, sample requests (entered on a form or uploaded from Excel), live stock availability, dispatch tracking, and MIS reports.

Phase 1 has a single user, the **Sampling In-charge**, and no login.

**Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind, PostgreSQL + Prisma, React Hook Form + Zod, TanStack Table, Recharts, ExcelJS, pdf-lib, Sonner, Lucide.

---

## 1. Run it locally

### Requirements

- Node.js 20.12 or newer (developed on Node 24)
- PostgreSQL 14 or newer, running on this machine

### First-time setup

From the project folder, run:

```powershell
npm install
```

```powershell
Copy-Item .env.example .env
```

Open `.env` and fill in your PostgreSQL password in `DATABASE_URL` and `DIRECT_URL`. Locally, both point to the same database. Then create the database:

```powershell
createdb -U postgres sampling_erp
```

Create the tables. This also applies the database safety rules: stock can't go negative, issued quantity can't exceed requested, and the same file can't be imported twice.

```powershell
npm run db:deploy
```

Add the standard sizes, thicknesses and finishes:

```powershell
npm run db:seed
```

Load your colours from the colour master Excel. Run it first without `--apply` to preview, then again with `--apply` to import:

```powershell
npm run import:colours -- "C:\Users\User\Downloads\PACIFIC Colors _ Master Sheet.xlsx"
```

```powershell
npm run import:colours -- "C:\Users\User\Downloads\PACIFIC Colors _ Master Sheet.xlsx" --apply
```

You can also import from the **Colour Master** page, which shows every row and lets you choose what to import. Both read the Eclipse series too: its codes are written with a letter (E-5001) and its heading, ECLIPSE SERIES, sits a few rows above them; it is imported as the series Eclipse.

### Start the app

```powershell
npm run dev
```

Open http://localhost:3400.

### Sample data

Your real database starts empty: only the colours you import, and the requests and stock you enter. To try every screen with realistic figures, load the sample data into the separate **test** database (`TEST_DATABASE_URL` in `.env`, see *3. Tests*), or, while you are still trying the app, into your real database (see *Sample data in your real database* below).

```powershell
npm run db:sample
```

This empties the test database, then loads about five months of sample activity ending today on your **real colour master**: every colour of the colour master Excel (219 colours in 6 series, Eclipse included, active and discontinued), read with the Colour Master page's own importer.

- **Stock**: opening stock in 5×10 · 20mm · Polish for every active colour, more sizes and finishes for the best-sellers, leftovers of most discontinued colours, and a few slow colours with no samples at all. Then weekly replenishments, monthly new arrivals and adjustments.
- **About 430 requests** (about 980 colour lines): Request Form (Excel) files emailed in, combined Excel sheets (with a corrected misspelling or an excluded note row now and then), and manual entries. Demand is realistic: a few best-selling colours, a long tail, some colours never asked for, and the odd request for a discontinued colour.
- **What happens next**: Live Status set to Pending, dispatches (full and partial, by courier, by hand, container…), requests completed or put on hold, quantities changed, and requests still open today.

Everything goes through the app's own rules, so stock, the ledger, history and MIS all agree. Run it again at any time to start fresh.

The colour master is taken from `PACIFIC Colors _ Master Sheet.xlsx` in your Downloads folder. If it is somewhere else, give the file (or set `COLOUR_MASTER_FILE` in `.env`):

```powershell
npm run db:sample -- "C:\path\to\PACIFIC Colors _ Master Sheet.xlsx"
```

#### Sample data in your real database (optional)

To try the same sample data at http://localhost:3400 with `npm run dev`, load it into your real database. Your colour master stays exactly as it is; only requests, stock, dispatches and uploads are added:

```powershell
npm run db:sample:real
```

**Before real use, remove it again.** This removes every request, stock line, dispatch and upload (including anything you entered while trying the app), and leaves only the colour master. Run it first without `--apply` to see what would be removed:

```powershell
npm run db:sample:clear
```

```powershell
npm run db:sample:clear -- --apply
```

Both commands refuse to touch a database that has requests or stock of its own (anything not loaded as sample data), so real work can't be wiped by them. Once real use has started, don't load sample data again.

Then start the app on the test database:

```powershell
npm run dev:test
```

Open http://localhost:3401. Your real data is still at http://localhost:3400 with `npm run dev`. Stop one before starting the other, because both use the same `.next` build folder.

`npm run test:db` also empties the test database, so run `npm run db:sample` again after it.

### Everyday commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server on port 3400 |
| `npm run db:sample` | Empty the **test** database and load the sample data into it (all colours of the colour master Excel) |
| `npm run dev:test` | Development server on the **test** database, port 3401 |
| `npm run db:sample:real` | Load the same sample data into your **real** database (colour master kept) |
| `npm run db:sample:clear -- --apply` | Remove the sample data from the real database before real use (without `--apply`: show what would go) |
| `npm run build` then `npm start` | Production build and server |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (no database needed) |
| `npm run test:db` | Database workflow tests (needs `TEST_DATABASE_URL`, see below) |
| `npm run db:studio` | Browse the database in Prisma Studio |
| `npm run db:migrate` | Create a new migration after changing `prisma/schema.prisma` (development only) |

---

## 2. How it works

### Pages

The sidebar has five entries, in the order the work flows: **Request Intake**, **Request Management**, **Inventory**, **Sampling MIS & Reports** and **Colour Master**. The pages of each are tabs along the top of the page; every page keeps its own URL. Opening the app (`/`) goes to **Sampling MIS & Reports → KPIs & Charts**.

The grouping lives in one file, `src/components/layout/navigation.ts`: to add a page to a section, add its tab there.

| Sidebar entry | Tab | Purpose |
|---|---|---|
| Request Intake | **Request Upload** | Upload the filled-in Excel Request Form (**Download Request Form (Excel)** gives the blank form to share; see *Request Form (Excel)*). Every row is checked and shown before anything is saved (see below). A stock check shows, for every line, the exact stock and every other specification of the same colour in stock (see *Stock availability and alternatives*). |
|  | **Request Form** | Enter a request received by phone or email. Pick any number of colours in one searchable *Colour Name* field: the Series comes with each colour (shown before its name on its card), and a name used in more than one series is listed under each, with its code. Each colour gets its own specifications (size, thickness, finish, quantity), and a colour can have more than one. Shows stock live as you type. It can also save the entry as a filled Excel form (the same Request Form). Also has the **Download Request Form (Excel)** button. |
|  | **Upload History** | Every imported file: counts, what was corrected or excluded, and which requests it created. |
| Request Management | **All Requests** | Every request, latest first, whether it came from an Excel upload or was entered by hand (**Add Manual Request** and **Upload Excel** buttons on the page; hand-entered requests are labelled *Manual entry*). S.No 1 is always the request received last. Requests are numbered (S.No) and their colour lines numbered under them (1.1, 1.2 …) in a ruled grid; expand one row or all to see each line's colour, size, thickness, finish, requested / issued / remaining / available / shortage. Live Status, Mode of Transport and Remarks start blank and are set by the In-charge right in the table. The last column, **Actions**, has **Edit** (the whole request: customer details, every colour line's colour / size / thickness / finish / quantity, status, transport, remarks; applied only on *Save changes*) and **Delete** (with a confirmation; see *Editing and deleting requests*). The header stays in view while scrolling, and S.No / Request ID (left) and Actions (right) stay put when the table scrolls sideways. Search and filters (including "Not set" status, see *Filters and downloads*), sorting, paging, column choice, and Download Excel (.xlsx) / Download PDF. |
|  | **Request History / Search** | Every request ever recorded — pending, completed and dispatched — searched by Customer and/or Requested By (partial, case-insensitive, with suggestions), date range, status and transport. Results are grouped by Request ID with each colour line, requested / issued / remaining, transport and remarks. Download Excel (.xlsx) / Download PDF of the same search. |
|  | Request detail (opened from a request) | **Edit request** opens the same full Edit dialog as the table; lines can also be edited one at a time. Edit status (Not set / Pending / Completed / Dispatched / Other; new requests start Not set, which counts as open like Pending), transport (Courier → tracking no., By Hand → person, Container, Other), remarks and lines. Record dispatches, print dispatch slips (PDF). Expand a line for its stock options. Shows the colour as recorded, the stock when the line was entered, and the full status and change history with timestamps. |
| Inventory | **Stock Balance** | Stock per Series + Code + Colour + Size + Thickness + Finish, with open demand and shortage. **Total requested qty** (after Free after demand) is the lifetime demand for the exact combination: every piece ever requested, on requests of any Live Status (not set, pending, completed, dispatched, other). Its **Complete Details** icon opens the combination's **Request History** page: the combination in one line (e.g. AURORA → ECHO WHITE → 5×10 → 20MM → POLISH), its total, number of requests and current balance, and every request with S.No., Date of Request, Customer Name, Requested By, Requested Quantity and Request No. (newest first, with a total; Download Excel / PDF). The page and the totals refresh by themselves when a request is uploaded, entered, edited or deleted. Listed in catalogue order with numbered headings: each series (1), each colour within it by code (1.1), each size of that colour (1.1.1), then all its thicknesses and finishes; series and colour headings show their combinations and pieces. Numbering follows the filters and runs across pages. Sorting by a column (balance, last movement…) shows a flat list instead. Filters: search, series, colour (All colours, grouped by series; with a series picked, only its colours), size, thickness, finish, stock. Download Excel (.xlsx) / Download PDF (with the same S.No and the filters applied). |
|  | **Add / Adjust Stock** | Opening stock, receipts, and adjustments (in or out, with a reason) by form or Excel upload. Each line starts with **Series Name**: choosing a series narrows the colour list, and choosing a colour fills in its series. The stock template has a Series Name column first; a colour that isn't in the series given is flagged in the preview. |
|  | **Stock Transactions** | The full stock ledger, with balance before and after each movement. Search, type and date filters. |
| Sampling MIS & Reports | KPIs & Charts + 4 reports | Five KPIs, four charts and four analytical reports (colour, series, customer, Requested By), all following one set of filters, with Excel and PDF export. See below. |
| Colour Master | **Colour Master** | Every colour with its **S.NO.** (first column): a fixed number per colour, listed 1, 2, 3…; a colour added later takes the next number, and a filter keeps each colour's number. Add colours (code optional) and import the colour master Excel. Search, series and status filters. The **Action** column (last) has **Edit** and **Delete**. **Edit** changes the Series Name (pick another series, or type a name to correct a misspelt series or add one), Colour Name, Colour Code, Status and Notes. Stock and requests stay linked to the colour, so the change shows everywhere at once, and request lines still note what they were recorded as. A series left with no colour is removed. **Delete** first shows what goes with the colour: its stock lines and pieces, stock ledger movements, request lines, requests and dispatches that contain only this colour (deleted entirely), and the series if it was its last colour. It deletes only after **Permanently Delete**, and when anything else is affected the In-charge must also tick that they understand. Everything goes in one transaction. If the colour's stock or requests changed after the numbers were shown, nothing is deleted. Other requests keep their other lines (renumbered), and their history notes the removed line. To keep a colour's history, mark it Discontinued instead. S.NO. numbers of deleted colours are not reused. |

### Filters and downloads

- **Filters.** Every list with filters (All Requests, Request History, Stock Balance, Stock Transactions, Colour Master and the MIS pages) takes any combination of them. Changes are collected, and a changed box is outlined in amber until it is applied: **Apply Filters** (or Enter in a text box) applies them all together, and **Clear Filters** removes them all (the number shows how many are applied). Sorting and paging apply straight away. On the server-side lists the applied filters are kept in the URL, so a filtered view can be refreshed, bookmarked or shared.
- **Downloads.** Where a list could be exported, there are now two buttons: **Download Excel (.xlsx)** and **Download PDF**. Both contain exactly the records the applied filters select (all pages, not just the one shown), in the order shown, with the same columns.
  - **Excel**: column headings on row 1 (frozen, with filter buttons), the same column order as before, every cell ruled, numbers right-aligned with thousands separators, real dates, and an A4 landscape print setup that repeats the heading row on every page.
  - **PDF**: A4 landscape with the title, the applied filters and totals at the top, the heading row repeated on every page, and page numbers. Column widths follow the content: IDs, dates and numbers are never cut, and long text wraps onto more lines.

### Request IDs

Each submission becomes **one parent request** (`SR-2026-00001`) with **one child line per colour + specification**. In an upload, rows with the same *Date + Customer + Requested By* make one request.

### Request Form (Excel)

The standard way to send sample requests from outside the app. **Download Request Form (Excel)** (on Request Upload and Request Form) generates the blank form with that day's colour master and options. Share it with everyone who requests samples; they fill it in Excel (desktop, web or mobile), save it and email it to the In-charge, who uploads it on Request Upload. No ERP access is needed to fill it.

- **Request Form** sheet (version 3.3): the same sections, fields and order as the Request Form in the app, laid out as a printed business form in the app's teal. One typeface (Arial) throughout.
  - **Letterhead**: the title and a line under it, over a teal rule. Set `COMPANY_NAME` in `.env` to print your company name under the title and in the page footer.
  - **A. Request Details**: Date of Request, Customer Name, Requested By (required) and Request Remarks side by side. Each has a shaded caption above a white box and a short hint below.
  - **B. Colour Names & Specifications**: 50 numbered lines, one per colour + specification (the same colour in another size or finish is another line). Columns: S.No · Series · Colour Name · Colour Code · Size (inches) · Thickness · Finish Type · Quantity (pcs) · Remarks. A strip above the headings says how each column is filled (*Select ▼*, *Auto*, *Number*, *Optional*), and required headings carry a `*`. The section bar shows the lines entered and the total quantity so far. Need more lines? Insert rows inside the table: the new rows keep the dropdowns and checks (but not the automatic Series and Colour Code; the colour is still recognised on upload).
- **Colour Name first:** the Colour Name dropdown lists every colour, A to Z. **Series** and **Colour Code** fill in by themselves from the colour picked (or from a colour code typed in its place); the Colour Code stays empty for colours without a code. A name used in more than one series is listed once per series as `Name | Series | Code`, so each entry is one colour. Section B carries the note "Select/enter the Colour Name first. The corresponding Series Name will be populated automatically." The Series keeps its dropdown, for a new colour that isn't in the list (picking one replaces the formula on that line), and picking a Series first on an empty line still narrows the Colour Name list to that series. A Series that doesn't match the colour picked turns amber. Size, Thickness and Finish Type have dropdowns too. A value that isn't in a list (a new colour or size) can still be typed: Excel warns, the person filling it in clicks Yes, and the upload preview flags it.
- **Colour-coded boxes:** white = fill in; grey = filled in for you; red = a required box still empty on a started line (and the request details once any line is entered); amber = a value not in the list (allowed; checked on upload).
- **Validation:** a real date; whole quantities from 1 to 100,000; length limits on text.
- **Protection:** the sheet is protected without a password, so headings and labels can't be changed by accident; only the white boxes take input. Inserting rows is allowed.
- **On screen:** no gridlines or row and column headings, and the rows down to the table heading stay frozen while the lines scroll.
- **Print-ready:** A4 landscape, one page wide (a blank form prints on two pages), the column strip and heading repeat on every page, footer with the form version and page numbers.
- **Other sheets**, with the same letterhead and section bars: **Instructions** (quick start, a field guide with examples, the cell colours, what to do for a new colour or more lines, a checklist before emailing; prints on two A4 pages) and **Colour List** (Series, Code, Name, Status, grouped by series, with counts, for searching and filtering). The lists behind the dropdowns are on a hidden sheet.
- **One definition:** the form and the upload parser share one layout definition (`src/lib/excel/request-layout.ts`), so the form's structure and the format the ERP imports can't drift apart.
- **Re-download after adding colours**, so the dropdowns include them. An older copy still works: a colour typed in is matched against the current master on upload.
- **Request Form → Download as Excel** writes a request entered in the app into this same form.

### Excel upload rules

- The file must be the Request Form (Excel). Every version 3 form is read the same way whatever its design (3.0 to 3.3 alike: the labels and headings are found by their text, not by fixed rows; forms up to 3.1 say Salesperson where 3.2 says Requested By, and both are read). Forms handed out before version 3 (each value to the right of its label) are still read, and so are older files laid out as one table with Request Date, Customer Name and Requested By (or Salesperson) on every row, including several requests in one sheet. Missing columns or request details are named in the error.
- A Colour Code in the file is checked against the colour: a code that doesn't match the colour named is flagged.
- Request Remarks from the form are saved on the request.
- If a row's Series and its Colour Name disagree (for example, the Series was changed after picking the colour), the row is flagged with the colour's real series so the In-charge picks the right one.
- Every row that has data is shown. Nothing is skipped silently: blank rows are counted and reported.
- Each row is checked for a known colour, valid size / thickness / finish, a whole-number quantity, the date, customer and Requested By.
- Colours are matched by any of these: the dropdown label (`Name | Series | Code`), the code alone, the name, or an alternative name (for example "Lagoon / Cielo" matches "Cielo"). Unknown names get "Did you mean…" suggestions. A name that exists in two series must include the series.
- Spellings are normalised: `5 X 10`, `10x5` and `5*10"` all become **5×10**, `2cm` becomes **20mm**, and `polished` becomes **Polish**. New sizes or finishes are allowed but flagged.
- Duplicate lines within a request are errors.
- If an identical request is already in the ERP, you are warned and must confirm before importing it.
- Rows can be corrected or excluded in the browser. The server re-reads the original file at import time and re-checks everything. The original and corrected values are both kept in the upload history.
- The same file can't be imported twice. This is enforced by a database rule on the file's fingerprint.

### Stock safety

- **Stock changes only through stock entries (additions and adjustments) and dispatches.** Creating, uploading or editing a request never changes stock.
- A **dispatch** is the explicit confirmation that samples were physically issued. It runs in one database transaction:
  - Each line can only be issued up to its outstanding quantity.
  - Each stock balance can only drop to zero, never below. The check happens inside the database update itself, so two people issuing the last pieces at the same moment can't both succeed.
  - Every deduction writes a ledger row linked to the dispatch and request.
  - If anything fails, nothing is changed.
- Double clicks and resubmits are harmless. Each dispatch carries a unique key, so a repeat returns the first dispatch and deducts nothing.
- PostgreSQL CHECK constraints back up the application rules: no negative stock, issued ≤ requested, and ledger rows must balance.
- Availability is **always calculated live** from current stock (Fully available / Partially available / Not available / Issued). It is never stored, so it can't go stale. Pages that show stock refresh it by themselves when any balance changes (see below).

### Stock availability and alternatives

Shown for every colour line on the upload preview (straight after the file is read), in the expanded lines of **All Requests**, and on every request detail page, from live stock in the database.

- Each line says one of:
  - **Available**, with the quantity in stock: the exact specification covers what is still to issue.
  - **Partially available**: "9 of 12 in stock · short 3".
  - **Not Available**: none of the exact specification, but other specifications of the same colour are in stock.
  - **No Stock Available**: no stock of the colour in any size, thickness or finish.
  - **Issued**: nothing left to issue.
- When the exact specification is short (not available or only partly) and the same colour is in stock in other specifications, the line shows the bold, highlighted link **Alternative Samples Available for This**. Clicking it lists every one of them with its available quantity. On All Requests, a request with such lines shows *Alternatives for N lines*, which opens its lines.
- **Exact match** is on Colour + Size + Thickness + Finish. **Alternatives** are every other size / thickness / finish of the **same colour** (same name, series and code) with stock above zero, custom specifications included, with the differing fields highlighted. Closest specifications come first. Another colour is never suggested.
- **Refreshes by itself.** These pages check every 15 seconds (and when you come back to the tab) whether any stock balance has changed, here or on another computer, and re-read the stock when it has. Whatever is open, typed or expanded on the page stays as it is.
- *On other open requests* shows pieces already asked for on other pending requests. On a request's own page, its own lines are not counted there. (All Requests leaves this column out.)
- In an upload, if several rows ask for the same exact specification and together exceed stock, the panel says so.
- **Information only.** Nothing is substituted and nothing is deducted. Lines are imported exactly as requested; stock moves only on dispatch.

### Request history

- History is never deleted or overwritten by later uploads. Each upload creates new requests, and the original file values stay in Upload History.
- Each request line keeps a **snapshot taken when it was entered**: colour name, series and code as they were, and the stock of that exact specification at that moment (`colour_name_at_entry`, `series_name_at_entry`, `colour_code_at_entry`, `stock_at_entry`). If the colour is renamed later, the line shows *Recorded as …* with the original label. If a line's specification is edited, the snapshot is retaken.
- Every status change, edit and dispatch is in the audit log with its timestamp, and is shown on the request page oldest first.
- Lines entered before the snapshot columns existed were back-filled with their colour labels; their stock at entry is unknown and shown as blank.

### Editing and deleting requests

- **Edit saves everything at once or nothing.** The Edit dialog sends the request fields and every colour line together; the server checks them all, then writes them in one transaction. Cancel (or closing with unsaved changes, after a "discard?" prompt) writes nothing.
- **An edit never moves stock.** Stock moves only when a dispatch is recorded; availability simply follows the edited lines.
- **Lines with issued pieces are protected.** Their colour and specification can't change, their quantity can't go below what was issued, and they can't be removed. Two lines can't share the same colour, size, thickness and finish.
- Lines are numbered 1, 2, 3 … in order; removing a line closes the gap. A line whose colour or specification changes gets a fresh snapshot (it is a new requirement).
- If lines were added or removed elsewhere after the dialog was opened, the save is refused with a request to reopen, so nobody's change is silently overwritten.
- **Delete** removes the request with all its colour lines, after a confirmation. If nothing was issued, stock isn't affected. If samples were already issued, the confirmation asks what happens to that stock, and Delete stays disabled until one is chosen:
  - *The samples were sent: keep stock as it is.* Stock stays deducted.
  - *The dispatch was a mistake: put the pieces back.* Each issued piece goes back to its stock line as an *Adjustment (+)* entry in the stock ledger.
  The dispatches go with the request. The stock ledger keeps every row, so balances still add up; rows that pointed at the deleted request are unlinked and their remarks end with "request SR-… deleted", so they can still be found by request number.
- Every edit and deletion is in the audit log (a deletion records the request number, customer, lines, dispatches and the stock choice).

### Sampling MIS & Reports

Sidebar entry **Sampling MIS & Reports**: tabs for *KPIs & Charts* (`/mis`) and the four reports (`/mis/reports/<name>`). Switching tabs keeps the filters. Everything is calculated from the database each time the page loads. Nothing is stored or estimated.

**Filters** (one bar, shared by every MIS page and kept in the URL, so a filtered view can be bookmarked; **Apply Filters** applies the changes together, **Clear Filters** goes back to This Month with no other filter):
- Period: Today, Yesterday, This Week (Monday–Sunday), This Month (default), Last Month, This Quarter, This Year (calendar quarters and year), All Time, or a Custom Date Range. "Today" is India time.
- Requested By and Customer: pick from the list. Names match exactly but regardless of capitalisation, so "ACME KITCHENS" and "Acme Kitchens" are one customer. A name that isn't on the list is refused on Apply rather than silently matching nothing.
- Series and Colour Name.

**The five KPIs** (pieces, never mixed with request counts):

| KPI | Definition |
|---|---|
| Total Sample Items Requested | Pieces on every request line in scope |
| Total Sample Items Issued | Pieces dispatched against those lines |
| Total Sample Items Pending | Pieces still to issue on open requests: Live Status **not set, Pending or Other**. Pieces left unissued on a request marked Completed or Dispatched are shown separately as "closed without issue", not as pending |
| Total Available Sample Stock | Pieces on hand **now**. Only the Series and Colour filters apply, because stock has no date, customer or Requested By |
| Request Fulfilment Rate | Issued ÷ Requested pieces |

So Requested = Issued + Pending + Closed without issue, always.

**How figures are counted:**
- Request figures go by **request date**. What was issued against a request counts with that request, even if it was dispatched later.
- A request is counted once however many lines it has (`COUNT(DISTINCT)`); pieces are summed line by line. With a colour or series filter, only the matching lines' pieces count.
- Totals of percentage columns are recomputed from the summed pieces, never averaged.

**Charts** (each has a Chart / Table switch, legend and tooltips): request trend by day / week / month (switch between pieces requested vs issued and the number of requests; empty periods shown as zero); top 10 most requested colours by pieces; Requested By performance (pieces requested vs issued, or request counts); request status distribution (Pending / Completed / Dispatched, plus Other and Not set if any).

**Reports** (search, click-to-sort columns, paging, totals row):

| Report | Shows |
|---|---|
| Colour-wise | Every requested colour ranked by pieces, with requests, customers, issued, pending, fulfilment, share of demand, current stock. Can include active colours never requested (the least requested). |
| Series-wise | Demand per series, how many of its colours were asked for, its most requested colour. |
| Customer-wise | Customers by demand, open requests, colours, Requested By names, first and last request. The name links to that customer's Request History. |
| Requested By-wise | Requests by status, customers served, pieces requested and issued, fulfilment. Links to Request History. |

**Exports:** every report has **Download Excel (.xlsx)** and **Download PDF** buttons. The file contains exactly what the screen shows: the same filters, report option, search and sort, the applied filters written at the top, a totals row, and the counting notes. PDFs are A4 landscape with the header repeated on each page. A report stops at 5,000 rows and says so.

To add a report: one entry in `src/lib/domain/mis-reports.ts` (columns, options, notes) and one loader in `src/lib/server/mis/reports.ts`. The report screen, its tab and both exports follow automatically.

---

## 3. Tests

`npm test` covers:
- size, thickness, finish, quantity and date parsing
- colour matching and suggestions
- availability calculation
- stock options: exact match, shortage, ordering of same-colour alternatives, colour with no stock
- upload row validation, grouping and duplicate detection
- the Request Form (Excel): its layout, dropdowns (the Colour Name first, the Series filled in from it, a name in two series listed once for each), validation and protection; uploads of each way of filling (picked, a code typed, a Series picked by hand, a file whose formulas were never calculated); 25 lines filled → read back with the request details; a Series / Colour mismatch flagged; a request from the app written into the form and read back the same; the Colour Code read and checked; version 3.0 forms (the first version 3 design), version 2 forms (value beside the label) and older one-table files still read
- colour-master parsing
- MIS periods (week, month, quarter and year boundaries), filters read from the URL, trend buckets, fulfilment rate, and report table search / sort / totals
- sidebar: five sections, every page in exactly one, one active tab per page
- Stock Balance catalogue order (series → colour code → size → thickness → finish, standard orders first) and its 1 / 1.1 / 1.1.1 numbering and totals

`npm run test:db` runs the real workflows against PostgreSQL:
- stock additions and adjustments
- availability changes
- dispatch deduction, partial dispatch, over-issue and no-stock refusals
- repeated and parallel dispatch submits
- two requests racing for the last pieces
- the complete Request Form workflow: the form downloaded from the real route, 25 lines picked from its own Colour Name dropdown (the Series filled in from it), "emailed" as a renamed copy, previewed and imported; every line, the request details and remarks checked in the database, and no stock movement
- Excel import, duplicate-file block, corrections, exclusions and duplicate-request confirmation
- stock options from live balances (sold-out specs drop out, open demand excludes the request's own lines)
- request-time snapshots surviving a colour rename, and refreshed when a line's spec changes
- Request History search: partial / case-insensitive names, pending + dispatched, date and status filters, paging across the whole database
- Stock Balance: catalogue order and numbering from the database, numbering carried across pages, renumbered under series / out-of-stock / short / search filters, flat list when sorted, and the Excel S.No; Total requested qty across every Live Status for the exact combination only (not another finish, not the same name in another series), its Request History newest first, a new request counted at once, and both downloads
- MIS against hand-worked figures: KPIs equal the request tables' own sums, no double counting with multi-colour requests, every filter, pending vs closed without issue, zero-filled trend, all four reports, and the Excel / PDF files

It needs a **separate** database in `.env`:

```
TEST_DATABASE_URL="postgresql://postgres:<password>@localhost:5432/sampling_erp_test?schema=public"
```

The database is created and migrated automatically. The tests **wipe it** on every run, so they refuse to run unless the database name ends in `_test` and differs from `DATABASE_URL`.

---

## 4. Production on Neon

1. Create a Neon project and database.
2. In the production environment, set two connection strings:
   - `DATABASE_URL`: the **pooled** connection string (host contains `-pooler`), with `?sslmode=require`.
   - `DIRECT_URL`: the **direct** connection string. Prisma uses it for migrations.
3. Apply the migrations once: `npm run db:deploy`.
4. Seed the specs: `npm run db:seed`.
5. Import the colours: `npm run import:colours -- "<file>" --apply`, or use the Colour Master page.
6. Build and start: `npm run build`, then `npm start`. Or deploy to any Node host that runs Next.js.

Not included yet, by design: Docker, authentication, multiple users and roles. The code is split into domain, Excel, server and UI layers so these can be added later without rework.

---

## 5. Project layout

```
prisma/
  schema.prisma          data model
  migrations/            SQL migrations (incl. CHECK constraints)
  seed.ts                standard sizes / thicknesses / finishes
scripts/
  import-colours.ts      colour master import from the command line
  sample-data.ts         sample data for the test database (npm run db:sample)
  with-test-db.mjs       runs a command on the test database instead of the real one
src/
  app/                   pages, server actions (app/actions), API routes (templates, exports, dispatch PDF, MIS exports)
  components/            UI by module: colours, requests, uploads, inventory, stock, history, mis, layout, ui
  lib/domain/            pure business rules: normalisation, dates, colour matching, availability, stock options, row validation,
                         MIS periods and filters (mis.ts), report catalogue (mis-reports.ts), table search/sort/totals (report-table.ts)
  lib/excel/             template builders and parsers (requests, stock, colour master), MIS report workbook
  lib/pdf/               report and list PDFs (one engine for MIS reports and the list downloads)
  lib/export/            one table definition → Download Excel (.xlsx) or Download PDF
  lib/server/            database services: colours, inventory, requests, uploads, stock options, history
  lib/server/mis/        MIS queries: shared filter SQL (scope), KPIs and charts (dashboard), reports, export builder
  lib/validation/        Zod schemas shared by forms and server actions
tests/unit/              no database
tests/integration/       real PostgreSQL (TEST_DATABASE_URL)
```
