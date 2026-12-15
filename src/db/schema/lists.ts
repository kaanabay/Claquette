import { sql } from "drizzle-orm";
import { boolean, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { createdAt, updatedAt } from "./columns";
import { imports } from "./imports";
import { mediaItems } from "./media";

// Personal lists ("Listelerim"): a watchlist, a year-end top 10… No rounds, rules or statuses;
// just an ordered collection that its owner keeps private, shows the people in their groups
// ("kişilerim", signed in) or shares by link with anyone.
export const listVisibility = pgEnum("list_visibility", ["private", "contacts", "public"]);
// How the list is shown by default: its manual order, by date (a "watched" diary), title or year.
export const listSort = pgEnum("list_sort", ["manual", "newest", "oldest", "title", "year"]);
// How the items look: full rows (notes and controls), compact rows, or a grid of covers.
export const listLayout = pgEnum("list_layout", ["rows", "compact", "posters"]);

export const lists = pgTable(
  "lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    // private = only the owner; contacts = people sharing a group with the owner, signed in; public = anyone
    // with the link, no login needed.
    visibility: listVisibility("visibility").notNull().default("private"),
    // Ranked lists show their order as numbers (Top 10); every list keeps a manual order.
    isRanked: boolean("is_ranked").notNull().default(false),
    sort: listSort("sort").notNull().default("manual"),
    // The owner's pick, what everyone sees first; a signed-in visitor may keep another (`listLayoutChoices`).
    layout: listLayout("layout").notNull().default("rows"),
    // Set = in the owner's archive: folded at the bottom of "Listelerim". Nothing else changes (a public
    // list keeps its link), and the owner takes it back out whenever they like.
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    // What the owner does with an item they mark finished ("İzledim") here, when they asked the list to
    // remember: true = take it off the list, false = keep it. Null = not remembered (the dialog keeps it).
    removeWhenFinished: boolean("remove_when_finished"),
    // The owner asked that what they finish leaves this list by itself ("Günlüğüne eklenen bu listeden
    // çıksın"): a new diary row or a shared list's finish, on or after the day the item came onto the list,
    // takes it off (src/modules/lists/watched.ts). An archived list keeps what it holds.
    removeWatched: boolean("remove_watched").notNull().default(false),
    // The owner's hand-made order of their lists ("Listelerim", ordered by hand): smaller first. Empty for a
    // list made since the order was last saved: such lists come first, newest first.
    position: integer("position"),
    // A list an import made (a Letterboxd watchlist, a Goodreads shelf): the import that made it ("Geri al"
    // deletes it) and the source's name for it ("letterboxd:watchlist"), so the same file adds to it.
    importId: uuid("import_id").references(() => imports.id, { onDelete: "set null" }),
    importKey: text("import_key"),
    // The catalog items imports have put on such a list (or found there): one the owner took off since is
    // not put back by a later export.
    importedItems: uuid("imported_items").array(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("lists_owner_idx").on(t.ownerId),
    uniqueIndex("lists_import_key_idx").on(t.ownerId, t.importKey).where(sql`${t.importKey} is not null`),
  ],
);

export const listItems = pgTable(
  "list_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    mediaItemId: uuid("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "restrict" }),
    // 0-based manual order; rewritten as a whole when the owner reorders.
    position: integer("position").notNull(),
    note: text("note"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("list_items_list_media_idx").on(t.listId, t.mediaItemId),
    index("list_items_list_position_idx").on(t.listId, t.position),
  ],
);

// Superseded by the diary (diary_entries): migration 0012 copied every row there, and nothing reads or
// writes this table any more. Kept for a release in case the copy needs checking; a later migration
// drops it. (It held one "İzledim" mark per person and catalog item, its latest day only.)
export const mediaFinishes = pgTable(
  "media_finishes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mediaItemId: uuid("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "restrict" }),
    listId: uuid("list_id").references(() => lists.id, { onDelete: "set null" }),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.mediaItemId] }), index("media_finishes_list_idx").on(t.listId)],
);

/**
 * A signed-in visitor's own layout for someone else's list (only when it differs from the owner's pick;
 * picking that again deletes the row, and the visitor follows the owner).
 */
export const listLayoutChoices = pgTable(
  "list_layout_choices",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    layout: listLayout("layout").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.listId] })],
);
