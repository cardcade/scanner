CREATE TABLE "owner" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "owner_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "storage_rule" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "storage_rule_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"game_id" text NOT NULL,
	"owner_id" integer,
	"keys" text[] NOT NULL,
	"container" text NOT NULL,
	"separate" boolean NOT NULL,
	CONSTRAINT "storage_rule_gameId_ownerId_unique" UNIQUE NULLS NOT DISTINCT("game_id","owner_id"),
	CONSTRAINT "rule_keys" CHECK (cardinality("storage_rule"."keys") >= 2),
	CONSTRAINT "rule_container" CHECK ("storage_rule"."container" in ('Box','Binder','Folder'))
);
--> statement-breakpoint
ALTER TABLE "intake_batch" DROP CONSTRAINT "batch_status";--> statement-breakpoint
ALTER TABLE "intake_batch" ADD COLUMN "owner_id" integer;--> statement-breakpoint
ALTER TABLE "intake_batch" ADD COLUMN "deleted_by" text;--> statement-breakpoint
ALTER TABLE "intake_batch" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "location" ADD COLUMN "owner_id" integer;--> statement-breakpoint
ALTER TABLE "location" ADD COLUMN "sorted_by" text;--> statement-breakpoint
ALTER TABLE "storage_rule" ADD CONSTRAINT "storage_rule_game_id_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."game"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_rule" ADD CONSTRAINT "storage_rule_owner_id_owner_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."owner"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "owner_name" ON "owner" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "intake_batch" ADD CONSTRAINT "intake_batch_owner_id_owner_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."owner"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_batch" ADD CONSTRAINT "intake_batch_deleted_by_user_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location" ADD CONSTRAINT "location_owner_id_owner_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."owner"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_batch" ADD CONSTRAINT "batch_status" CHECK ("intake_batch"."status" in ('draft','committed','deleted'));--> statement-breakpoint
-- Every box so far was sorted by rarity, then color.
UPDATE "location" SET "sorted_by" = 'rarity,color' WHERE "box_number" IS NOT NULL;
