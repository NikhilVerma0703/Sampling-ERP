-- Live Status starts blank: new requests have no status until the In-charge sets one.
-- A blank status counts as open demand, the same as Pending. Existing requests keep theirs.
ALTER TABLE "sample_requests" ALTER COLUMN "status" DROP NOT NULL,
ALTER COLUMN "status" DROP DEFAULT;
