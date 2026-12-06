import { boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { createdAt, updatedAt } from "./columns";

// Importing someone's history from another site (see src/modules/imports): their own export file, read in
// their browser. What it brings goes into their diary and personal lists, never into the shared lists.
export const importSource = pgEnum("import_source", ["letterboxd", "goodreads"]);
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
    added: integer("added").notNull().default(0),
    updated: integer("updated").notNull().default(0),
    listItems: integer("list_items").notNull().default(0),
    changes: jsonb("changes").$type<ImportChange[]>().notNull().default([]),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("imports_user_idx").on(t.userId, t.createdAt)],
);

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
