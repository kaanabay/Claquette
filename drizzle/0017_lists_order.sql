-- "Listelerim" can be ordered: by last change (as until now, the default), by hand, by creation or by title.
-- users.lists_order is the person's choice; lists.position is a list's place when ordered by hand (null until
-- the person first orders by hand, and for lists made since: those come first). Existing data is unchanged.
CREATE TYPE "public"."lists_order" AS ENUM('updated', 'manual', 'created', 'title');--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "lists_order" "lists_order" DEFAULT 'updated' NOT NULL;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "position" integer;