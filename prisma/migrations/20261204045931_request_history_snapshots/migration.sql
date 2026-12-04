-- AlterTable
ALTER TABLE "request_items" ADD COLUMN     "colour_code_at_entry" TEXT,
ADD COLUMN     "colour_name_at_entry" TEXT,
ADD COLUMN     "series_name_at_entry" TEXT,
ADD COLUMN     "stock_at_entry" INTEGER;

-- CreateIndex
CREATE INDEX "sample_requests_request_date_idx" ON "sample_requests"("request_date");

-- Backfill the colour snapshot of existing lines from the current colour master.
-- (Stock at entry is left NULL for them: it was not recorded at the time.)
UPDATE "request_items" i
SET "colour_name_at_entry" = c."name",
    "series_name_at_entry" = s."name",
    "colour_code_at_entry" = c."code"
FROM "colours" c
JOIN "series" s ON s."id" = c."series_id"
WHERE c."id" = i."colour_id" AND i."colour_name_at_entry" IS NULL;
