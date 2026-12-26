ALTER TABLE "location" ADD COLUMN "box_number" integer;--> statement-breakpoint
ALTER TABLE "location" ADD COLUMN "full" boolean DEFAULT false NOT NULL;