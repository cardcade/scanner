CREATE TABLE "market_price" (
	"printing_id" integer NOT NULL,
	"finish" text NOT NULL,
	"nm" numeric(12, 2) NOT NULL,
	"lp" numeric(12, 2),
	"mp" numeric(12, 2),
	"hp" numeric(12, 2),
	CONSTRAINT "market_price_printing_id_finish_pk" PRIMARY KEY("printing_id","finish")
);
--> statement-breakpoint
CREATE TABLE "price_update" (
	"game_id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"list_date" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "market_price" ADD CONSTRAINT "market_price_printing_id_finish_printing_finish_printing_id_finish_fk" FOREIGN KEY ("printing_id","finish") REFERENCES "public"."printing_finish"("printing_id","finish") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_update" ADD CONSTRAINT "price_update_game_id_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."game"("id") ON DELETE no action ON UPDATE no action;