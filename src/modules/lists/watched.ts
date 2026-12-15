import "server-only";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Executor } from "@/db";
import { listItems, lists } from "@/db/schema";
import { watchedSince } from "@/modules/diary/domain";
import type { RemovedListItem } from "./service";

// A list may ask that what its owner finishes leaves it by itself (`lists.remove_watched`, "Günlüğüne
// eklenen bu listeden çıksın"). Every way a watch is written calls this: "İzledim" on a list, "Günlüğe
// ekle", finishing in a shared list, an import, a connection. Only a watch on or after the day the item
// came onto the list counts (`watchedSince`), so a history import doesn't empty a list of films to see again.

/** A watch of a catalog item: the day it happened (null: unknown, never takes anything off). */
export type Watch = { mediaItemId: string; day: string | null };

/** An item that leaves a list, with the list's name for the notice. */
export type ListRemoval = RemovedListItem & { listTitle: string };

/** The items the watches take off the person's lists that ask for it (archived lists keep theirs). */
export async function watchedListItems(
  executor: Executor,
  userId: string,
  watches: readonly Watch[],
  options: { exceptListId?: string } = {},
): Promise<ListRemoval[]> {
  const dated = watches.filter((watch) => watch.day !== null);
  if (dated.length === 0) return [];
  const rows = await executor
    .select({
      id: listItems.id,
      listId: listItems.listId,
      mediaItemId: listItems.mediaItemId,
      position: listItems.position,
      note: listItems.note,
      addedAt: listItems.addedAt,
      listTitle: lists.title,
    })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .where(
      and(
        eq(lists.ownerId, userId),
        eq(lists.removeWatched, true),
        isNull(lists.archivedAt),
        inArray(listItems.mediaItemId, [...new Set(dated.map((watch) => watch.mediaItemId))]),
        options.exceptListId ? ne(listItems.listId, options.exceptListId) : undefined,
      ),
    );
  return rows.filter((row) => dated.some((watch) => watch.mediaItemId === row.mediaItemId && watchedSince(watch.day, row.addedAt)));
}

/** Takes those items off and hands them back, for the notice and "Geri al". */
export async function removeWatchedFromLists(
  executor: Executor,
  userId: string,
  watches: readonly Watch[],
  options: { exceptListId?: string } = {},
): Promise<ListRemoval[]> {
  const removals = await watchedListItems(executor, userId, watches, options);
  if (removals.length === 0) return [];
  await executor.delete(listItems).where(inArray(listItems.id, removals.map((removal) => removal.id)));
  await executor
    .update(lists)
    .set({ updatedAt: new Date() })
    .where(inArray(lists.id, [...new Set(removals.map((removal) => removal.listId))]));
  return removals;
}

/** A removal as "Geri al" needs it (the list's name stays behind). */
export const removedItemOf = ({ id, listId, mediaItemId, position, note, addedAt }: ListRemoval): RemovedListItem => ({
  id,
  listId,
  mediaItemId,
  position,
  note,
  addedAt,
});
