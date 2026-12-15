import { boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { createdAt, updatedAt } from "./columns";

// Importing someone's history from another site (see src/modules/imports): their own export file, read in
// their browser. What it brings goes into their diary and personal lists, never into the shared lists (a new
// watch counts there as any watch does: src/modules/entries/from-diary.ts).
export const importSource = pgEnum("import_source", ["letterboxd", "goodreads", "trakt"]);
// running = being written (a closed page leaves it so; the same file uploaded again continues it).
export const importStatus = pgEnum("import_status", ["running", "done", "undone"]);

/** A diary row as it was before an import changed it, to put back on "Geri al". */
export type ImportChange = {
  id: string;
  watchedOn: string | null;
  rating: number | null;
  rewatch: boolean;
  note: string | null;
  importId: string | null;
  importKey: string | null;
};

// One run of an import. Rows and lists it created carry its id (diary_entries.import_id,
// lists.import_id); rows it changed are kept here as they were (`changes`), so "Geri al" can undo it.
export const imports = pgTable(
  "imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: importSource("source").notNull(),
    status: importStatus("status").notNull().default("running"),
    // Written by a connection on its own (src/modules/connections), not from a file: "Geri al" keeps its links,
    // so what it undid never comes back with the next sync.
    automatic: boolean("automatic").notNull().default(false),
    added: integer("added").notNull().default(0),
    updated: integer("updated").notNull().default(0),
    listItems: integer("list_items").notNull().default(0),
    changes: jsonb("changes").$type<ImportChange[]>().notNull().default([]),
    linkChanges: jsonb("link_changes").$type<ImportLinkChange[]>().notNull().default([]),
    // What its new diary rows set off elsewhere (items that left the person's lists, shared list items they
    // finished), put back on "Geri al".
    effects: jsonb("effects").$type<ImportEffect[]>().notNull().default([]),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("imports_user_idx").on(t.userId, t.createdAt)],
);

/**
 * What a run's new diary rows set off, put back on "Geri al": a list item taken off a list that asks for
 * it (`lists.remove_watched`), or a shared list item they finished for the person (with what they had there).
 */
export type ImportEffect =
  | { kind: "list_item"; item: { id: string; listId: string; mediaItemId: string; position: number; note: string | null; addedAt: string } }
  | { kind: "progress"; entryId: string; previous: "planned" | "in_progress" | "completed" | "dropped" | "skipped" | null; leftPool: boolean };

/** An import link as it was before a run changed it (null: the run made it), to put back on "Geri al". */
export type ImportLinkChange = { key: string; before: { entryId: string; merged: boolean; seen: ImportSeen | null; importId: string | null } | null };

/** A catalog item an imported title may be: what the import page shows to pick from. */
export type ImportCandidate = {
  provider: string;
  externalId: string;
  mediaType: string;
  title: string;
  originalTitle: string | null;
  year: number | null;
  creators: string[];
  imageUrl: string | null;
  /** A season of a series: its number and how many episodes it has (an import counts a season finished by them). */
  seasonNumber?: number;
  episodes?: number | null;
};

// matched = found (by the import or picked by the person); uncertain = candidates to pick from;
// missing = nothing found; skipped = the person said none of them.
export const importMatchStatus = pgEnum("import_match_status", ["matched", "uncertain", "missing", "skipped"]);

// What each title of a person's export turned out to be, kept so the same file uploaded again asks the
// sources nothing: a match never changes (a Letterboxd film is always the same TMDB film). Only
// "missing" is asked again, a day later at the earliest.
export const importMatches = pgTable(
  "import_matches",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: importSource("source").notNull(),
    // The export's own name for the title: "film:the godfather|1972", "book:4671" (a Goodreads book id).
    sourceKey: text("source_key").notNull(),
    status: importMatchStatus("status").notNull(),
    choice: jsonb("choice").$type<ImportCandidate>(),
    candidates: jsonb("candidates").$type<ImportCandidate[]>().notNull().default([]),
    // True when the person picked (or skipped) it themselves; the import never overrides that.
    byPerson: boolean("by_person").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.source, t.sourceKey] })],
);

/** What the source said about a watch when it was last imported (a note as its hash): see planTitle. */
export type ImportSeen = { day: string | null; rating: number | null; rewatch: boolean; note: string | null };

// Every watch an import has brought, by the source's name for it ("letterboxd:diary:…", "trakt:history:…"),
// and the diary row it went to: its own row, or (`merged`) the row its rating and note went to. The row id
// is no foreign key on purpose: when the person deletes the row, the link stays and says so, and the same
// watch is never brought back by a later export (a row put back with "Geri al" keeps its id, so it is found
// again). `seen` is what the source said last time: a later export changes only what changed there since,
// so an edit made in Claquette stays (null: not known, for links made before it was kept).
export const importLinks = pgTable(
  "import_links",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    entryId: uuid("entry_id").notNull(),
    merged: boolean("merged").notNull().default(false),
    seen: jsonb("seen").$type<ImportSeen>(),
    // The run that made or last changed the link ("Geri al" puts it back as it was).
    importId: uuid("import_id").references(() => imports.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] }), index("import_links_entry_idx").on(t.userId, t.entryId)],
);
