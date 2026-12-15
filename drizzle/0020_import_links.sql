-- Imports, a second time: Trakt as a source; every watch an import brought, linked to the diary row it went to
-- (so a row the person deleted is never brought back, and a later export changes only what changed there);
-- the runs' link changes for "Geri al"; and the items imports put on a list (one taken off stays off).
-- Filled from what is already there: a link for each imported diary row, and each imported list's items.
-- Diary rows and lists keep their values.
ALTER TYPE "public"."import_source" ADD VALUE 'trakt';--> statement-breakpoint
CREATE TABLE "import_links" (
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"entry_id" uuid NOT NULL,
	"merged" boolean DEFAULT false NOT NULL,
	"seen" jsonb,
	"import_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_links_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "imported_items" uuid[];--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "link_changes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "import_links" ADD CONSTRAINT "import_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_links" ADD CONSTRAINT "import_links_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_links_entry_idx" ON "import_links" USING btree ("user_id","entry_id");--> statement-breakpoint
INSERT INTO "import_links" ("user_id", "key", "entry_id", "merged", "seen", "import_id")
SELECT "user_id", "import_key", "id", false, NULL, "import_id" FROM "diary_entries" WHERE "import_key" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "lists" SET "imported_items" = COALESCE((SELECT array_agg("media_item_id") FROM "list_items" WHERE "list_items"."list_id" = "lists"."id"), '{}')
WHERE "import_key" IS NOT NULL;
