-- Importing history from Letterboxd and Goodreads: each run of an import, what each title of a person's
-- export turned out to be (so the same file asks the sources nothing again), and on diary rows and lists
-- the import that wrote them. A diary row may now have no day (finished elsewhere, date unknown).
-- New tables and empty columns; existing rows keep their values.
CREATE TYPE "public"."import_match_status" AS ENUM('matched', 'uncertain', 'missing', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."import_source" AS ENUM('letterboxd', 'goodreads');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('running', 'done', 'undone');--> statement-breakpoint
CREATE TABLE "import_matches" (
	"user_id" text NOT NULL,
	"source" "import_source" NOT NULL,
	"source_key" text NOT NULL,
	"status" "import_match_status" NOT NULL,
	"choice" jsonb,
	"candidates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"by_person" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_matches_user_id_source_source_key_pk" PRIMARY KEY("user_id","source","source_key")
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source" "import_source" NOT NULL,
	"status" "import_status" DEFAULT 'running' NOT NULL,
	"added" integer DEFAULT 0 NOT NULL,
	"updated" integer DEFAULT 0 NOT NULL,
	"list_items" integer DEFAULT 0 NOT NULL,
	"changes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "diary_entries" ALTER COLUMN "watched_on" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "import_id" uuid;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "import_key" text;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD COLUMN "import_id" uuid;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD COLUMN "import_key" text;--> statement-breakpoint
ALTER TABLE "import_matches" ADD CONSTRAINT "import_matches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "imports_user_idx" ON "imports" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "diary_entries_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lists_import_key_idx" ON "lists" USING btree ("owner_id","import_key") WHERE "lists"."import_key" is not null;--> statement-breakpoint
CREATE INDEX "diary_entries_import_idx" ON "diary_entries" USING btree ("import_id");--> statement-breakpoint
CREATE UNIQUE INDEX "diary_entries_import_key_idx" ON "diary_entries" USING btree ("user_id","import_key") WHERE "diary_entries"."import_key" is not null;