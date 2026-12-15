-- Connections (Bağlantılar): a person's Letterboxd or Trakt link that keeps bringing what they log there,
-- and imports.automatic for the runs such a link writes on its own. Only adds; nothing already there changes.
CREATE TYPE "public"."connection_provider" AS ENUM('letterboxd', 'trakt');--> statement-breakpoint
CREATE TABLE "connections" (
	"user_id" text NOT NULL,
	"provider" "connection_provider" NOT NULL,
	"handle" text NOT NULL,
	"media_types" text[] DEFAULT '{movie}'::text[] NOT NULL,
	"is_private" boolean DEFAULT false NOT NULL,
	"since" timestamp with time zone DEFAULT now() NOT NULL,
	"cursor" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secret" text,
	"pending" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checked_at" timestamp with time zone,
	"synced_at" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connections_user_id_provider_pk" PRIMARY KEY("user_id","provider")
);
--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "automatic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;