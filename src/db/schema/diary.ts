import { sql } from "drizzle-orm";
import { boolean, check, date, index, pgTable, smallint, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { createdAt, updatedAt } from "./columns";
import { imports } from "./imports";
import { lists } from "./lists";
import { mediaItems } from "./media";

// The diary ("Günlük"): each time a person finished something outside the shared lists, on its day.
// Watching a film again is another row (`rewatch`). "İzledim" on a personal list writes here too
// (`list_id`: where it was marked); a catalog item counts as finished for the person while they have a
// row for it. The shared lists keep their own progress (entry_progress); pages that say "finished"
// read both.
//
// Who else sees a row (on a profile, to people sharing a group): one marked on a list follows that
// list's visibility now (public = seen); one without a list (logged directly, or its list deleted)
// follows `is_private`. Rows written from a list start private, so a deleted list hides them.
//
// A row may have no day (`watched_on` null): something finished on another site without a date (an
// imported Letterboxd "watched" without a diary entry, a Goodreads "read" without a date). It counts as
// finished, shows apart in the diary ("Tarihsiz") and no year counts it.
export const diaryEntries = pgTable(
  "diary_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mediaItemId: uuid("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "restrict" }),
    // The day, as the person picked it (no time of day, so no time zone moves it); null = not known.
    watchedOn: date("watched_on", { mode: "string" }),
    rating: smallint("rating"),
    rewatch: boolean("rewatch").notNull().default(false),
    note: text("note"),
    listId: uuid("list_id").references(() => lists.id, { onDelete: "set null" }),
    isPrivate: boolean("is_private").notNull().default(false),
    // The import that wrote or last changed the row ("Geri al" deletes or restores it), and the source's
    // own name for this watch ("letterboxd:diary:https://boxd.it/…"): the same file again finds it.
    importId: uuid("import_id").references(() => imports.id, { onDelete: "set null" }),
    importKey: text("import_key"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("diary_entries_user_day_idx").on(t.userId, t.watchedOn),
    index("diary_entries_user_media_idx").on(t.userId, t.mediaItemId),
    index("diary_entries_list_idx").on(t.listId),
    index("diary_entries_import_idx").on(t.importId),
    uniqueIndex("diary_entries_import_key_idx").on(t.userId, t.importKey).where(sql`${t.importKey} is not null`),
    check("diary_entries_rating_range", sql`${t.rating} is null or ${t.rating} between 1 and 10`),
  ],
);
