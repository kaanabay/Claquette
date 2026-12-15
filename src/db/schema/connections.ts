import { sql } from "drizzle-orm";
import { boolean, jsonb, pgEnum, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { createdAt, updatedAt } from "./columns";

// A person's link to another site that keeps bringing what they log there (src/modules/connections):
// Letterboxd through its public RSS feed, Trakt through its API. Only what was logged after `since` comes;
// the history before it comes with the export file (İçe aktar). What it brings is written like an import
// (an `imports` run marked `automatic`), into the person's diary only.
export const connectionProvider = pgEnum("connection_provider", ["letterboxd", "trakt"]);

/** A title held back from an automatic sync (an import title: see src/modules/imports/domain.ts). */
export type ConnectionTitle = {
  key: string;
  mediaType: "movie" | "book" | "tv";
  title: string;
  year: number | null;
  creators: string[];
  isbns: string[];
  watches: { key: string; day: string | null; rating: number | null; rewatch: boolean; note: string | null }[];
  tmdb?: number | null;
  season?: number | null;
};

export const connections = pgTable(
  "connections",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: connectionProvider("provider").notNull(),
    // The person's name on the site (a Letterboxd username, a Trakt slug).
    handle: text("handle").notNull(),
    // What it brings: "movie", "tv" (Trakt asks; Letterboxd has films only).
    mediaTypes: text("media_types")
      .array()
      .notNull()
      .default(sql`'{movie}'::text[]`),
    // The diary rows it writes are seen only by the person ("Yalnız ben göreyim").
    isPrivate: boolean("is_private").notNull().default(false),
    // Only what was logged on the site after this moment comes.
    since: timestamp("since", { withTimezone: true }).notNull().defaultNow(),
    // The site's own state between syncs (Trakt: when it last changed what).
    cursor: jsonb("cursor").$type<Record<string, string>>().notNull().default({}),
    // Encrypted tokens (Trakt), never sent to the browser.
    secret: text("secret"),
    // Titles an automatic sync held back: Claquette has other values for them; "Şimdi eşitle" asks.
    pending: jsonb("pending").$type<ConnectionTitle[]>().notNull().default([]),
    // When a sync last started (one at a time, at most every 15 minutes on its own) and last went through.
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    syncedAt: timestamp("synced_at", { withTimezone: true }),
    // Why the last sync failed (the site unreachable, the account gone), for the page.
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider] })],
);
