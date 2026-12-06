-- The diary ("Günlük"): every finish outside the shared lists, one row each, rewatches included.
-- Adds a table and copies each "İzledim" mark (media_finishes) into it as one row on its day (Turkey's
-- calendar), keeping the list it was marked on; those rows start private, as marks did without a list.
-- media_finishes is only read here, not changed or dropped.
CREATE TABLE "diary_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"media_item_id" uuid NOT NULL,
	"watched_on" date NOT NULL,
	"rating" smallint,
	"rewatch" boolean DEFAULT false NOT NULL,
	"note" text,
	"list_id" uuid,
	"is_private" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "diary_entries_rating_range" CHECK ("diary_entries"."rating" is null or "diary_entries"."rating" between 1 and 10)
);
--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "diary_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "diary_entries_media_item_id_media_items_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "diary_entries_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "diary_entries_user_day_idx" ON "diary_entries" USING btree ("user_id","watched_on");--> statement-breakpoint
CREATE INDEX "diary_entries_user_media_idx" ON "diary_entries" USING btree ("user_id","media_item_id");--> statement-breakpoint
CREATE INDEX "diary_entries_list_idx" ON "diary_entries" USING btree ("list_id");--> statement-breakpoint
INSERT INTO "diary_entries" ("user_id", "media_item_id", "watched_on", "list_id", "is_private", "created_at", "updated_at")
SELECT "user_id", "media_item_id", ("finished_at" AT TIME ZONE 'Europe/Istanbul')::date, "list_id", true, "created_at", "updated_at"
FROM "media_finishes";
