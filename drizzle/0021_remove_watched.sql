-- A personal list may take what its owner finishes off by itself (lists.remove_watched, off for every list),
-- and an import run keeps the items its new diary rows took off lists, to put them back on "Geri al".
-- Only adds columns; nothing already there changes.
ALTER TABLE "lists" ADD COLUMN "remove_watched" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "effects" jsonb DEFAULT '[]'::jsonb NOT NULL;