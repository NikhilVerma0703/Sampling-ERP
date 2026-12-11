-- S.NO. on the Colour Master: a fixed serial number for every colour.
-- The colours already in the master are numbered 1, 2, 3… in the order the Colour Master
-- lists them (series order, then colour code, colours without a code last, then name).
-- A colour added later takes the next number.
ALTER TABLE "colours" ADD COLUMN "serial_no" SERIAL NOT NULL;

UPDATE "colours" AS c
SET "serial_no" = o.n
FROM (
  SELECT co."id", ROW_NUMBER() OVER (ORDER BY s."sort_order", s."name", co."code" ASC NULLS LAST, co."name", co."id") AS n
  FROM "colours" co
  JOIN "series" s ON s."id" = co."series_id"
) AS o
WHERE o."id" = c."id";

-- The next colour continues after the last number (1 when the master is empty).
SELECT setval(pg_get_serial_sequence('colours', 'serial_no'), COALESCE((SELECT MAX("serial_no") FROM "colours"), 0) + 1, false);

-- CreateIndex
CREATE UNIQUE INDEX "colours_serial_no_key" ON "colours"("serial_no");
