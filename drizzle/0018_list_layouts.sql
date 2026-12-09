-- A personal list's layout: full rows (as until now, the default), compact rows or a grid of covers.
-- lists.layout is the owner's pick, what everyone sees first; list_layout_choices keeps a signed-in visitor's
-- own pick for someone else's list. Existing data is unchanged.
CREATE TYPE "public"."list_layout" AS ENUM('rows', 'compact', 'posters');--> statement-breakpoint
CREATE TABLE "list_layout_choices" (
	"user_id" text NOT NULL,
	"list_id" uuid NOT NULL,
	"layout" "list_layout" NOT NULL,
	CONSTRAINT "list_layout_choices_user_id_list_id_pk" PRIMARY KEY("user_id","list_id")
);
--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "layout" "list_layout" DEFAULT 'rows' NOT NULL;--> statement-breakpoint
ALTER TABLE "list_layout_choices" ADD CONSTRAINT "list_layout_choices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_layout_choices" ADD CONSTRAINT "list_layout_choices_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;