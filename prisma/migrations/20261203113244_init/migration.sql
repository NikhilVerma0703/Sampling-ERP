-- CreateEnum
CREATE TYPE "ColourStatus" AS ENUM ('ACTIVE', 'DISCONTINUED');

-- CreateEnum
CREATE TYPE "ColourSource" AS ENUM ('MASTER_IMPORT', 'MANUAL', 'REQUEST_UPLOAD', 'STOCK_UPLOAD');

-- CreateEnum
CREATE TYPE "SpecKind" AS ENUM ('SIZE', 'THICKNESS', 'FINISH');

-- CreateEnum
CREATE TYPE "StockEntryKind" AS ENUM ('OPENING', 'RECEIPT', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "StockTxnType" AS ENUM ('ADDITION', 'DEDUCTION', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT');

-- CreateEnum
CREATE TYPE "RequestSource" AS ENUM ('FORM', 'UPLOAD');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'COMPLETED', 'DISPATCHED', 'OTHER');

-- CreateEnum
CREATE TYPE "TransportMode" AS ENUM ('COURIER', 'BY_HAND', 'CONTAINER', 'OTHER');

-- CreateEnum
CREATE TYPE "UploadStatus" AS ENUM ('IMPORTED', 'REJECTED');

-- CreateTable
CREATE TABLE "series" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "colours" (
    "id" TEXT NOT NULL,
    "series_id" TEXT NOT NULL,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "status" "ColourStatus" NOT NULL DEFAULT 'ACTIVE',
    "source" "ColourSource" NOT NULL DEFAULT 'MANUAL',
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "colours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spec_options" (
    "id" TEXT NOT NULL,
    "kind" "SpecKind" NOT NULL,
    "value" TEXT NOT NULL,
    "value_key" TEXT NOT NULL,
    "is_standard" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 100,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spec_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_items" (
    "id" TEXT NOT NULL,
    "colour_id" TEXT NOT NULL,
    "size_id" TEXT NOT NULL,
    "thickness_id" TEXT NOT NULL,
    "finish_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "reorder_level" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_entries" (
    "id" TEXT NOT NULL,
    "entry_no" TEXT NOT NULL,
    "kind" "StockEntryKind" NOT NULL,
    "entry_date" DATE NOT NULL,
    "reference" TEXT,
    "remarks" TEXT,
    "file_hash" TEXT,
    "file_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transactions" (
    "id" TEXT NOT NULL,
    "stock_item_id" TEXT NOT NULL,
    "type" "StockTxnType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "delta" INTEGER NOT NULL,
    "balance_before" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "txn_date" DATE NOT NULL,
    "stock_entry_id" TEXT,
    "dispatch_id" TEXT,
    "request_id" TEXT,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sample_requests" (
    "id" TEXT NOT NULL,
    "request_no" TEXT NOT NULL,
    "request_date" DATE NOT NULL,
    "customer_name" TEXT NOT NULL,
    "salesperson" TEXT NOT NULL,
    "source" "RequestSource" NOT NULL,
    "upload_id" TEXT,
    "fingerprint" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "status_other" TEXT,
    "transport_mode" "TransportMode",
    "tracking_number" TEXT,
    "hand_person_name" TEXT,
    "transport_other" TEXT,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sample_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_items" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "colour_id" TEXT NOT NULL,
    "size_id" TEXT NOT NULL,
    "thickness_id" TEXT NOT NULL,
    "finish_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "issued_qty" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "source_row" INTEGER,

    CONSTRAINT "request_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_uploads" (
    "id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "status" "UploadStatus" NOT NULL,
    "sheet_name" TEXT,
    "total_rows" INTEGER NOT NULL,
    "imported_rows" INTEGER NOT NULL,
    "excluded_rows" INTEGER NOT NULL,
    "corrected_rows" INTEGER NOT NULL DEFAULT 0,
    "request_count" INTEGER NOT NULL,
    "rows_snapshot" JSONB NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatches" (
    "id" TEXT NOT NULL,
    "dispatch_no" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "dispatch_date" DATE NOT NULL,
    "transport_mode" "TransportMode",
    "tracking_number" TEXT,
    "hand_person_name" TEXT,
    "transport_other" TEXT,
    "remarks" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispatches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch_lines" (
    "id" TEXT NOT NULL,
    "dispatch_id" TEXT NOT NULL,
    "request_item_id" TEXT NOT NULL,
    "stock_item_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "dispatch_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counters" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "counters_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "changes" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "series_name_key_key" ON "series"("name_key");

-- CreateIndex
CREATE UNIQUE INDEX "colours_code_key" ON "colours"("code");

-- CreateIndex
CREATE INDEX "colours_name_key_idx" ON "colours"("name_key");

-- CreateIndex
CREATE UNIQUE INDEX "colours_series_id_name_key_key" ON "colours"("series_id", "name_key");

-- CreateIndex
CREATE UNIQUE INDEX "spec_options_kind_value_key_key" ON "spec_options"("kind", "value_key");

-- CreateIndex
CREATE INDEX "stock_items_size_id_thickness_id_finish_id_idx" ON "stock_items"("size_id", "thickness_id", "finish_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_items_colour_id_size_id_thickness_id_finish_id_key" ON "stock_items"("colour_id", "size_id", "thickness_id", "finish_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_entries_entry_no_key" ON "stock_entries"("entry_no");

-- CreateIndex
CREATE UNIQUE INDEX "stock_entries_file_hash_key" ON "stock_entries"("file_hash");

-- CreateIndex
CREATE INDEX "stock_transactions_stock_item_id_created_at_idx" ON "stock_transactions"("stock_item_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_transactions_request_id_idx" ON "stock_transactions"("request_id");

-- CreateIndex
CREATE INDEX "stock_transactions_created_at_idx" ON "stock_transactions"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "sample_requests_request_no_key" ON "sample_requests"("request_no");

-- CreateIndex
CREATE INDEX "sample_requests_created_at_idx" ON "sample_requests"("created_at");

-- CreateIndex
CREATE INDEX "sample_requests_status_idx" ON "sample_requests"("status");

-- CreateIndex
CREATE INDEX "sample_requests_fingerprint_idx" ON "sample_requests"("fingerprint");

-- CreateIndex
CREATE INDEX "sample_requests_customer_name_idx" ON "sample_requests"("customer_name");

-- CreateIndex
CREATE INDEX "sample_requests_salesperson_idx" ON "sample_requests"("salesperson");

-- CreateIndex
CREATE INDEX "request_items_colour_id_size_id_thickness_id_finish_id_idx" ON "request_items"("colour_id", "size_id", "thickness_id", "finish_id");

-- CreateIndex
CREATE UNIQUE INDEX "request_items_request_id_line_no_key" ON "request_items"("request_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "request_items_request_id_colour_id_size_id_thickness_id_fin_key" ON "request_items"("request_id", "colour_id", "size_id", "thickness_id", "finish_id");

-- CreateIndex
CREATE INDEX "request_uploads_file_hash_idx" ON "request_uploads"("file_hash");

-- CreateIndex
CREATE INDEX "request_uploads_created_at_idx" ON "request_uploads"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "dispatches_dispatch_no_key" ON "dispatches"("dispatch_no");

-- CreateIndex
CREATE UNIQUE INDEX "dispatches_idempotency_key_key" ON "dispatches"("idempotency_key");

-- CreateIndex
CREATE INDEX "dispatches_request_id_idx" ON "dispatches"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "dispatch_lines_dispatch_id_request_item_id_key" ON "dispatch_lines"("dispatch_id", "request_item_id");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entity_id_idx" ON "audit_logs"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "colours" ADD CONSTRAINT "colours_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_colour_id_fkey" FOREIGN KEY ("colour_id") REFERENCES "colours"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_size_id_fkey" FOREIGN KEY ("size_id") REFERENCES "spec_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_thickness_id_fkey" FOREIGN KEY ("thickness_id") REFERENCES "spec_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_finish_id_fkey" FOREIGN KEY ("finish_id") REFERENCES "spec_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_stock_item_id_fkey" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_stock_entry_id_fkey" FOREIGN KEY ("stock_entry_id") REFERENCES "stock_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_dispatch_id_fkey" FOREIGN KEY ("dispatch_id") REFERENCES "dispatches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "sample_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sample_requests" ADD CONSTRAINT "sample_requests_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "request_uploads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "sample_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_colour_id_fkey" FOREIGN KEY ("colour_id") REFERENCES "colours"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_size_id_fkey" FOREIGN KEY ("size_id") REFERENCES "spec_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_thickness_id_fkey" FOREIGN KEY ("thickness_id") REFERENCES "spec_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_finish_id_fkey" FOREIGN KEY ("finish_id") REFERENCES "spec_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatches" ADD CONSTRAINT "dispatches_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "sample_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_lines" ADD CONSTRAINT "dispatch_lines_dispatch_id_fkey" FOREIGN KEY ("dispatch_id") REFERENCES "dispatches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_lines" ADD CONSTRAINT "dispatch_lines_request_item_id_fkey" FOREIGN KEY ("request_item_id") REFERENCES "request_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_lines" ADD CONSTRAINT "dispatch_lines_stock_item_id_fkey" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Data-integrity guards the database enforces on its own ───
-- A stock balance can never go below zero.
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_quantity_non_negative" CHECK ("quantity" >= 0);
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_reorder_level_non_negative" CHECK ("reorder_level" IS NULL OR "reorder_level" >= 0);
-- Ledger rows are positive amounts whose signed delta matches the balance change.
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_balance_consistent" CHECK ("balance_after" = "balance_before" + "delta" AND "balance_after" >= 0 AND abs("delta") = "quantity");
-- Requested quantity is positive, and issued quantity can never exceed it (no double deduction).
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_issued_within_requested" CHECK ("issued_qty" >= 0 AND "issued_qty" <= "quantity");
ALTER TABLE "dispatch_lines" ADD CONSTRAINT "dispatch_lines_quantity_positive" CHECK ("quantity" > 0);
-- Only one confirmed import per file (rejected uploads may repeat).
CREATE UNIQUE INDEX "request_uploads_imported_file_hash_key" ON "request_uploads" ("file_hash") WHERE "status" = 'IMPORTED';
