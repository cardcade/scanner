CREATE TABLE "look" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "look_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"game_id" text NOT NULL,
	"card_id" integer NOT NULL,
	"key" text NOT NULL,
	"image_url" text,
	"hash" "bytea",
	"hashed_at" timestamp with time zone,
	CONSTRAINT "look_gameId_key_unique" UNIQUE("game_id","key")
);
--> statement-breakpoint
ALTER TABLE "printing" ADD COLUMN "look_id" integer;--> statement-breakpoint
ALTER TABLE "look" ADD CONSTRAINT "look_game_id_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."game"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "look" ADD CONSTRAINT "look_card_id_card_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."card"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printing" ADD CONSTRAINT "printing_look_id_look_id_fk" FOREIGN KEY ("look_id") REFERENCES "public"."look"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "printing_look_id_index" ON "printing" USING btree ("look_id");