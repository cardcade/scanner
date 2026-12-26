ALTER TABLE "market_price" ALTER COLUMN "nm" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "market_price" ADD COLUMN "buy" numeric(12, 2);--> statement-breakpoint
-- Counts as out of date, so the buylist prices are fetched as soon as someone opens the app.
UPDATE "price_update" SET "finished_at" = NULL, "started_at" = NULL;
