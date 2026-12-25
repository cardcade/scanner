CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "card" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "card_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"game_id" text NOT NULL,
	"source_id" text NOT NULL,
	"name" text NOT NULL,
	"search_name" text NOT NULL,
	CONSTRAINT "card_gameId_sourceId_unique" UNIQUE("game_id","source_id")
);
--> statement-breakpoint
CREATE TABLE "card_set" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "card_set_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"game_id" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"set_type" text,
	"released_at" date,
	CONSTRAINT "card_set_gameId_code_unique" UNIQUE("game_id","code")
);
--> statement-breakpoint
CREATE TABLE "external_id" (
	"printing_id" integer NOT NULL,
	"provider" text NOT NULL,
	"finish" text DEFAULT '' NOT NULL,
	"value" text NOT NULL,
	CONSTRAINT "external_id_printing_id_provider_finish_pk" PRIMARY KEY("printing_id","provider","finish")
);
--> statement-breakpoint
CREATE TABLE "game" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_finish" (
	"game_id" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"sort" smallint NOT NULL,
	CONSTRAINT "game_finish_game_id_code_pk" PRIMARY KEY("game_id","code")
);
--> statement-breakpoint
CREATE TABLE "market_price" (
	"printing_id" integer NOT NULL,
	"finish" text NOT NULL,
	"source" text NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"price" numeric(12, 2) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "market_price_printing_id_finish_source_pk" PRIMARY KEY("printing_id","finish","source")
);
--> statement-breakpoint
CREATE TABLE "printing" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "printing_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"game_id" text NOT NULL,
	"card_id" integer NOT NULL,
	"set_id" integer NOT NULL,
	"source_id" text NOT NULL,
	"collector_number" text NOT NULL,
	"default_language" text DEFAULT 'en' NOT NULL,
	"rarity" text,
	"artist" text,
	"alt_name" text,
	"search_alt_name" text,
	"image_small" text,
	"image_normal" text,
	"released_at" date,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "printing_gameId_sourceId_unique" UNIQUE("game_id","source_id")
);
--> statement-breakpoint
CREATE TABLE "printing_finish" (
	"printing_id" integer NOT NULL,
	"finish" text NOT NULL,
	CONSTRAINT "printing_finish_printing_id_finish_pk" PRIMARY KEY("printing_id","finish")
);
--> statement-breakpoint
CREATE TABLE "intake_batch" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "intake_batch_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"game_id" text NOT NULL,
	"source" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"total_cost" numeric(12, 2),
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"committed_by" text,
	"committed_at" timestamp with time zone,
	CONSTRAINT "batch_status" CHECK ("intake_batch"."status" in ('draft','committed')),
	CONSTRAINT "batch_cost" CHECK ("intake_batch"."total_cost" >= 0)
);
--> statement-breakpoint
CREATE TABLE "intake_line" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "intake_line_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"batch_id" integer NOT NULL,
	"printing_id" integer NOT NULL,
	"finish" text NOT NULL,
	"condition" text NOT NULL,
	"language" text NOT NULL,
	"quantity" integer NOT NULL,
	"location_id" integer NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "line_condition" CHECK ("intake_line"."condition" in ('NM','LP','MP','HP','DMG')),
	CONSTRAINT "line_quantity" CHECK ("intake_line"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "location" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "location_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"parent_id" integer,
	"name" text NOT NULL,
	CONSTRAINT "location_parentId_name_unique" UNIQUE NULLS NOT DISTINCT("parent_id","name")
);
--> statement-breakpoint
CREATE TABLE "sku" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "sku_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"code" text NOT NULL,
	"printing_id" integer NOT NULL,
	"finish" text NOT NULL,
	"condition" text NOT NULL,
	"language" text NOT NULL,
	CONSTRAINT "sku_code_unique" UNIQUE("code"),
	CONSTRAINT "sku_printingId_finish_condition_language_unique" UNIQUE("printing_id","finish","condition","language"),
	CONSTRAINT "sku_condition" CHECK ("sku"."condition" in ('NM','LP','MP','HP','DMG'))
);
--> statement-breakpoint
CREATE TABLE "stock_level" (
	"sku_id" integer NOT NULL,
	"location_id" integer NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "stock_level_sku_id_location_id_pk" PRIMARY KEY("sku_id","location_id"),
	CONSTRAINT "stock_not_negative" CHECK ("stock_level"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_movement" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_movement_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"sku_id" integer NOT NULL,
	"location_id" integer NOT NULL,
	"delta" integer NOT NULL,
	"reason" text NOT NULL,
	"batch_id" integer,
	"unit_cost" numeric(12, 4),
	"note" text,
	"staff_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "movement_not_zero" CHECK ("stock_movement"."delta" <> 0),
	CONSTRAINT "movement_reason" CHECK ("stock_movement"."reason" in ('intake','sale','move','correction'))
);
--> statement-breakpoint
CREATE TABLE "mtg_card" (
	"card_id" integer PRIMARY KEY NOT NULL,
	"colors" text[] NOT NULL,
	"color_identity" text[] NOT NULL,
	"mana_cost" text,
	"mana_value" real,
	"type_line" text,
	"oracle_text" text,
	"power" text,
	"toughness" text,
	"layout" text NOT NULL,
	"faces" jsonb,
	"legalities" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mtg_printing" (
	"printing_id" integer PRIMARY KEY NOT NULL,
	"frame" text,
	"border_color" text,
	"frame_effects" text[] NOT NULL,
	"promo_types" text[] NOT NULL,
	"full_art" boolean NOT NULL,
	"textless" boolean NOT NULL,
	"oversized" boolean NOT NULL,
	"serialized" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card" ADD CONSTRAINT "card_game_id_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."game"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_set" ADD CONSTRAINT "card_set_game_id_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."game"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_id" ADD CONSTRAINT "external_id_printing_id_printing_id_fk" FOREIGN KEY ("printing_id") REFERENCES "public"."printing"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_finish" ADD CONSTRAINT "game_finish_game_id_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."game"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_price" ADD CONSTRAINT "market_price_printing_id_finish_printing_finish_printing_id_finish_fk" FOREIGN KEY ("printing_id","finish") REFERENCES "public"."printing_finish"("printing_id","finish") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printing" ADD CONSTRAINT "printing_game_id_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."game"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printing" ADD CONSTRAINT "printing_card_id_card_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."card"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printing" ADD CONSTRAINT "printing_set_id_card_set_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."card_set"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printing_finish" ADD CONSTRAINT "printing_finish_printing_id_printing_id_fk" FOREIGN KEY ("printing_id") REFERENCES "public"."printing"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_batch" ADD CONSTRAINT "intake_batch_game_id_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."game"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_batch" ADD CONSTRAINT "intake_batch_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_batch" ADD CONSTRAINT "intake_batch_committed_by_user_id_fk" FOREIGN KEY ("committed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_line" ADD CONSTRAINT "intake_line_batch_id_intake_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."intake_batch"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_line" ADD CONSTRAINT "intake_line_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_line" ADD CONSTRAINT "intake_line_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_line" ADD CONSTRAINT "intake_line_printing_id_finish_printing_finish_printing_id_finish_fk" FOREIGN KEY ("printing_id","finish") REFERENCES "public"."printing_finish"("printing_id","finish") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location" ADD CONSTRAINT "location_parent_id_location_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sku" ADD CONSTRAINT "sku_printing_id_printing_id_fk" FOREIGN KEY ("printing_id") REFERENCES "public"."printing"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sku" ADD CONSTRAINT "sku_printing_id_finish_printing_finish_printing_id_finish_fk" FOREIGN KEY ("printing_id","finish") REFERENCES "public"."printing_finish"("printing_id","finish") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_level" ADD CONSTRAINT "stock_level_sku_id_sku_id_fk" FOREIGN KEY ("sku_id") REFERENCES "public"."sku"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_level" ADD CONSTRAINT "stock_level_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_sku_id_sku_id_fk" FOREIGN KEY ("sku_id") REFERENCES "public"."sku"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_batch_id_intake_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."intake_batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_staff_id_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mtg_card" ADD CONSTRAINT "mtg_card_card_id_card_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."card"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mtg_printing" ADD CONSTRAINT "mtg_printing_printing_id_printing_id_fk" FOREIGN KEY ("printing_id") REFERENCES "public"."printing"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "card_search_trgm" ON "card" USING gin ("search_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "external_id_provider_value_index" ON "external_id" USING btree ("provider","value");--> statement-breakpoint
CREATE INDEX "printing_set_id_collector_number_index" ON "printing" USING btree ("set_id","collector_number");--> statement-breakpoint
CREATE INDEX "printing_card_id_index" ON "printing" USING btree ("card_id");--> statement-breakpoint
CREATE INDEX "printing_alt_trgm" ON "printing" USING gin ("search_alt_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "intake_line_batch_id_index" ON "intake_line" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "stock_level_location_id_index" ON "stock_level" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "stock_movement_sku_id_created_at_index" ON "stock_movement" USING btree ("sku_id","created_at");--> statement-breakpoint
CREATE INDEX "stock_movement_batch_id_index" ON "stock_movement" USING btree ("batch_id");