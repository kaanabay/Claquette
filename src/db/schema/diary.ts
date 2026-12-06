import { sql } from "drizzle-orm";
import { boolean, check, date, index, pgTable, smallint, text, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { createdAt, updatedAt } from "./columns";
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
    // The day, as the person picked it (no time of day, so no time zone moves it).
    watchedOn: date("watched_on", { mode: "string" }).notNull(),
    rating: smallint("rating"),
    rewatch: boolean("rewatch").notNull().default(false),
    note: text("note"),
    listId: uuid("list_id").references(() => lists.id, { onDelete: "set null" }),
    isPrivate: boolean("is_private").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("diary_entries_user_day_idx").on(t.userId, t.watchedOn),
    index("diary_entries_user_media_idx").on(t.userId, t.mediaItemId),
    index("diary_entries_list_idx").on(t.listId),
    check("diary_entries_rating_range", sql`${t.rating} is null or ${t.rating} between 1 and 10`),
  ],
);
