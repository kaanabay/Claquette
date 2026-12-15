import "server-only";
import { and, count, eq, inArray, isNull, max, sql } from "drizzle-orm";
import { db, type Executor, type Transaction } from "@/db";
import { diaryEntries, entries, entryProgress, listItems, listLayoutChoices, lists, mediaItems, users } from "@/db/schema";
import { AppError, type BatchResult } from "@/lib/action-state";
import { isUuid } from "@/lib/utils";
import { resolveMediaItem, type MediaInput } from "@/modules/media/service";
import { titleColumns } from "@/modules/media/columns";
import { formatTitle } from "@/modules/media/titles";
import type { SortKey } from "@/modules/media/sort";
import { isSameItemSet, MAX_LIST_ITEMS, orderLists, type ListLayout, type ListsOrder, type ListVisibility } from "./domain";
import { isRewatch, type DiarySnapshot } from "@/modules/diary/domain";
import { entriesFor, restoreDiaryEntries, snapshotOf } from "@/modules/diary/service";
import { rememberedChoice } from "./finishes";
import { removedItemOf, removeWatchedFromLists } from "./watched";
import { finishSharedFromWatches, undoSharedFinishes, type SharedFinish } from "@/modules/entries/from-diary";
import { listSeenBy } from "./queries";

export type ListFields = { title: string; description: string | null; visibility: ListVisibility; isRanked: boolean };

const notFound = () => new AppError("Liste bulunamadı.");

/** Only the owner may change a list; anyone else gets "not found" (lists don't reveal they exist). */
async function requireOwnList(userId: string, listId: string) {
  if (!isUuid(listId)) throw notFound();
  const [list] = await db.select({ ownerId: lists.ownerId }).from(lists).where(eq(lists.id, listId)).limit(1);
  if (!list || list.ownerId !== userId) throw notFound();
}

/** Same check inside a transaction, locking the list row so concurrent changes run one by one. */
async function lockOwnList(tx: Transaction, userId: string, listId: string) {
  if (!isUuid(listId)) throw notFound();
  const [list] = await tx.select({ ownerId: lists.ownerId }).from(lists).where(eq(lists.id, listId)).for("update");
  if (!list || list.ownerId !== userId) throw notFound();
}

async function requireOwnItem(userId: string, itemId: string) {
  if (!isUuid(itemId)) throw new AppError("Öge bulunamadı.");
  const [item] = await db
    .select({ id: listItems.id, listId: listItems.listId, ownerId: lists.ownerId })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .where(eq(listItems.id, itemId))
    .limit(1);
  if (!item || item.ownerId !== userId) throw new AppError("Öge bulunamadı.");
  return item;
}

const touch = (executor: Executor, listId: string) =>
  executor.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, listId));

export async function createList(userId: string, fields: ListFields): Promise<string> {
  const [list] = await db
    .insert(lists)
    .values({ ownerId: userId, ...fields })
    .returning({ id: lists.id });
  return list.id;
}

export async function updateList(userId: string, listId: string, fields: Partial<ListFields & { sort: SortKey }>): Promise<void> {
  await requireOwnList(userId, listId);
  await db.update(lists).set(fields).where(eq(lists.id, listId));
}

/**
 * How the list's items look. The owner's pick is what everyone sees first (not a change to the list:
 * "Son değişen" stays). A visitor keeps their own pick; picking the owner's again follows the owner.
 */
/**
 * "Günlüğüne eklenen bu listeden çıksın" on or off. Turning it on asks first when the list holds items the
 * owner finished already (`existing: "ask"` hands back how many and changes nothing): they go now
 * ("remove", handed back for "Geri al") or stay ("keep"). From then on new watches take items off
 * (`lists/watched.ts`).
 */
export async function setRemoveWatched(
  userId: string,
  listId: string,
  on: boolean,
  existing: "ask" | "remove" | "keep",
): Promise<{ count: number } | { removed: RemovedListItem[] }> {
  await requireOwnList(userId, listId);
  if (!on) {
    await db.update(lists).set({ removeWatched: false }).where(eq(lists.id, listId));
    return { removed: [] };
  }
  return db.transaction(async (tx) => {
    await lockOwnList(tx, userId, listId);
    const finished = existing === "keep" ? [] : await finishedItems(tx, userId, listId);
    if (existing === "ask" && finished.length > 0) return { count: finished.length };
    await tx.update(lists).set({ removeWatched: true }).where(eq(lists.id, listId));
    if (finished.length === 0) return { removed: [] };
    await tx.delete(listItems).where(inArray(listItems.id, finished.map((item) => item.id)));
    await touch(tx, listId);
    return { removed: finished };
  });
}

/** The list's items the owner finished: a row in their diary, or done in a shared list. */
async function finishedItems(executor: Executor, userId: string, listId: string): Promise<RemovedListItem[]> {
  const items = await executor.select().from(listItems).where(eq(listItems.listId, listId));
  if (items.length === 0) return [];
  const ids = [...new Set(items.map((item) => item.mediaItemId))];
  const logged = await executor
    .selectDistinct({ mediaItemId: diaryEntries.mediaItemId })
    .from(diaryEntries)
    .where(and(eq(diaryEntries.userId, userId), inArray(diaryEntries.mediaItemId, ids)));
  const shared = await executor
    .selectDistinct({ mediaItemId: entries.mediaItemId })
    .from(entryProgress)
    .innerJoin(entries, eq(entries.id, entryProgress.entryId))
    .where(and(eq(entryProgress.userId, userId), eq(entryProgress.status, "completed"), inArray(entries.mediaItemId, ids)));
  const done = new Set([...logged, ...shared].map((row) => row.mediaItemId));
  return items.filter((item) => done.has(item.mediaItemId));
}

export async function setListLayout(userId: string, listId: string, layout: ListLayout): Promise<void> {
  const list = await listSeenBy(userId, listId);
  if (!list) throw notFound();
  if (list.ownerId === userId) {
    await db.update(lists).set({ layout, updatedAt: sql`${lists.updatedAt}` }).where(eq(lists.id, listId));
  } else if (layout === list.layout) {
    await db.delete(listLayoutChoices).where(and(eq(listLayoutChoices.userId, userId), eq(listLayoutChoices.listId, listId)));
  } else {
    await db
      .insert(listLayoutChoices)
      .values({ userId, listId, layout })
      .onConflictDoUpdate({ target: [listLayoutChoices.userId, listLayoutChoices.listId], set: { layout } });
  }
}

/** Into the owner's archive (folded at the bottom of "Listelerim") or back out; nothing else about the list changes. */
export async function setListArchived(userId: string, listId: string, archived: boolean): Promise<void> {
  await requireOwnList(userId, listId);
  await db
    .update(lists)
    .set({ archivedAt: archived ? new Date() : null })
    .where(eq(lists.id, listId));
}

export async function deleteList(userId: string, listId: string): Promise<void> {
  await requireOwnList(userId, listId);
  await db.delete(lists).where(eq(lists.id, listId));
}

/** Appends an item (dated `addedAt`, now by default); returns the new row's id. */
export async function addListItem(
  userId: string,
  listId: string,
  media: MediaInput,
  note: string | null,
  addedAt?: Date,
): Promise<string> {
  await requireOwnList(userId, listId);
  const item = await resolveMediaItem(media, userId); // provider calls stay outside the transaction

  return db.transaction(async (tx) => {
    await lockOwnList(tx, userId, listId); // concurrent adds get distinct positions
    const [{ total, last }] = await tx
      .select({ total: count(), last: max(listItems.position) })
      .from(listItems)
      .where(eq(listItems.listId, listId));
    if (total >= MAX_LIST_ITEMS) throw new AppError(`Bir listede en fazla ${MAX_LIST_ITEMS} öge olabilir.`);

    const inserted = await tx
      .insert(listItems)
      .values({ listId, mediaItemId: item.id, position: (last ?? -1) + 1, note, addedAt })
      .onConflictDoNothing({ target: [listItems.listId, listItems.mediaItemId] })
      .returning({ id: listItems.id });
    if (inserted.length === 0) throw new AppError(`“${formatTitle(item)}” zaten bu listede.`);
    await touch(tx, listId);
    return inserted[0].id;
  });
}

/**
 * "Yeni liste" in "Listeme ekle": a new list, private and unranked, holding the item. Settings stay
 * as for any list (the owner changes them on the list's page). Returns both ids for "Geri al".
 */
export async function createListWithItem(
  userId: string,
  title: string,
  media: MediaInput,
): Promise<{ listId: string; itemId: string }> {
  const item = await resolveMediaItem(media, userId); // provider calls stay outside the transaction
  return db.transaction(async (tx) => {
    const [list] = await tx
      .insert(lists)
      .values({ ownerId: userId, title, description: null, visibility: "private", isRanked: false })
      .returning({ id: lists.id });
    const [row] = await tx
      .insert(listItems)
      .values({ listId: list.id, mediaItemId: item.id, position: 0, note: null })
      .returning({ id: listItems.id });
    return { listId: list.id, itemId: row.id };
  });
}

/**
 * "Geri al" after "Yeni liste": takes the item off the list again, and deletes the list if that leaves
 * it empty. A list the owner has filled meanwhile stays. Returns whether the list is gone.
 */
export async function undoNewList(userId: string, listId: string, itemId: string): Promise<{ deleted: boolean }> {
  return db.transaction(async (tx) => {
    await lockOwnList(tx, userId, listId);
    await tx.delete(listItems).where(and(eq(listItems.id, itemId), eq(listItems.listId, listId)));
    const [{ total }] = await tx.select({ total: count() }).from(listItems).where(eq(listItems.listId, listId));
    if (total > 0) {
      await touch(tx, listId);
      return { deleted: false };
    }
    await tx.delete(lists).where(eq(lists.id, listId));
    return { deleted: true };
  });
}

/** Adds several picked items, each on its own; a note is kept only when a single item is added. */
export async function addListItems(
  userId: string,
  listId: string,
  items: { key: string; label: string; media: MediaInput }[],
  note: string | null,
  addedAt?: Date,
): Promise<BatchResult> {
  const result: BatchResult = { added: [], ids: [], failed: [] };
  for (const item of items) {
    try {
      result.ids.push(await addListItem(userId, listId, item.media, items.length === 1 ? note : null, addedAt));
      result.added.push(item.key);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      result.failed.push({ key: item.key, label: item.label, message: error.message });
    }
  }
  return result;
}

/** What it takes to put a removed item back where it was ("Geri al"). */
export type RemovedListItem = { id: string; listId: string; mediaItemId: string; position: number; note: string | null; addedAt: Date };

/** Removes an item and returns it, so the owner can undo the removal. */
export async function removeListItem(userId: string, itemId: string): Promise<{ title: string; removed: RemovedListItem }> {
  await requireOwnItem(userId, itemId);
  const [removed] = await db.delete(listItems).where(eq(listItems.id, itemId)).returning();
  if (!removed) throw new AppError("Öge bulunamadı.");
  await touch(db, removed.listId);
  const [media] = await db
    .select(titleColumns)
    .from(mediaItems)
    .where(eq(mediaItems.id, removed.mediaItemId));
  return { title: media ? formatTitle(media) : "Öge", removed };
}

/**
 * Puts a removed item back with its note, position and date. The data comes back from the
 * browser, which is fine: it only ever touches the owner's own list, with values they could set.
 */
/**
 * Puts back items a watch took off by themselves (`remove_watched`), each on its own: one whose list is gone,
 * full or holding it again is left out.
 */
export async function restoreListItems(userId: string, items: readonly RemovedListItem[]): Promise<number> {
  let restored = 0;
  for (const item of items) {
    try {
      await restoreListItem(userId, item);
      restored += 1;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
    }
  }
  return restored;
}

export async function restoreListItem(userId: string, item: RemovedListItem): Promise<void> {
  await db.transaction(async (tx) => {
    await lockOwnList(tx, userId, item.listId);
    const [{ total }] = await tx.select({ total: count() }).from(listItems).where(eq(listItems.listId, item.listId));
    if (total >= MAX_LIST_ITEMS) throw new AppError(`Bir listede en fazla ${MAX_LIST_ITEMS} öge olabilir.`);
    const inserted = await tx
      .insert(listItems)
      .values(item)
      .onConflictDoNothing()
      .returning({ id: listItems.id });
    if (inserted.length === 0) throw new AppError("Öge zaten listede.");
    await touch(tx, item.listId);
  });
}

/**
 * What "Geri al" needs after a mark changed: the diary row it wrote (`created`), the row whose day it
 * moved (`changed`, with the day before), the rows it deleted, the item if it left its list, and what the
 * list remembered.
 */
export type FinishUndo = {
  mediaItemId: string;
  created: string | null;
  changed: { id: string; watchedOn: string | null } | null;
  deleted: DiarySnapshot[];
  removed: RemovedListItem | null;
  /** Items the mark took off the person's other lists that ask for it (`lists.remove_watched`). */
  alsoRemoved: RemovedListItem[];
  /** Shared list items the mark finished for the person (`entries/from-diary.ts`). */
  shared: SharedFinish[];
  list: { id: string; removeWhenFinished: boolean | null } | null;
};

/**
 * Marks a list item finished on `day` ("İzledim"). The mark is the person's, for the catalog item: a
 * diary row (`diary_entries`) marked on this list. Marking it again changes the day of the latest row,
 * unless `again` asks for another one (a rewatch). With `remove` the item also leaves the list and the
 * mark stays. With `remember` the list keeps that choice for the next time; without it the list forgets any.
 * A list that takes what its owner finishes off by itself (`remove_watched`) does so whatever was chosen,
 * and so do their other such lists holding the item (`alsoLeft` names them). In the shared lists they take
 * part in, the item counts as finished for them (`undo.shared`).
 */
export async function finishListItem(
  userId: string,
  itemId: string,
  choice: { day: string; again: boolean; remove: boolean; remember: boolean },
): Promise<{ title: string; mediaType: string; removed: boolean; alsoLeft: string[]; undo: FinishUndo }> {
  const owned = await requireOwnItem(userId, itemId);
  let alsoLeft: string[] = [];
  const undo = await db.transaction(async (tx) => {
    const [list] = await tx
      .select({ ownerId: lists.ownerId, removeWhenFinished: lists.removeWhenFinished, removeWatched: lists.removeWatched })
      .from(lists)
      .where(eq(lists.id, owned.listId))
      .for("update");
    const [item] = await tx.select().from(listItems).where(eq(listItems.id, itemId));
    if (!list || list.ownerId !== userId || !item) throw new AppError("Öge bulunamadı.");

    const rows = await entriesFor(tx, userId, item.mediaItemId);
    const latest = rows[0];
    let created: string | null = null;
    let changed: FinishUndo["changed"] = null;
    if (latest && !choice.again) {
      changed = { id: latest.id, watchedOn: latest.watchedOn };
      await tx.update(diaryEntries).set({ watchedOn: choice.day }).where(eq(diaryEntries.id, latest.id));
    } else {
      const [row] = await tx
        .insert(diaryEntries)
        .values({
          userId,
          mediaItemId: item.mediaItemId,
          watchedOn: choice.day,
          rewatch: isRewatch(choice.again && latest !== undefined, rows.map((row) => row.watchedOn), choice.day),
          listId: item.listId,
          // A row marked on a list follows the list's visibility; private once the list is gone.
          isPrivate: true,
        })
        .returning({ id: diaryEntries.id });
      created = row.id;
    }

    // Such a list doesn't ask, so there is no choice to remember either.
    const remove = choice.remove || list.removeWatched;
    const remembered = list.removeWatched ? list.removeWhenFinished : rememberedChoice(choice.remove, choice.remember);
    const changedList = remembered !== list.removeWhenFinished;
    if (changedList) await tx.update(lists).set({ removeWhenFinished: remembered }).where(eq(lists.id, item.listId));
    if (remove) {
      await tx.delete(listItems).where(eq(listItems.id, item.id));
      await touch(tx, item.listId);
    }
    const others = await removeWatchedFromLists(tx, userId, [{ mediaItemId: item.mediaItemId, day: choice.day }], { exceptListId: item.listId });
    alsoLeft = others.map((removal) => removal.listTitle);
    return {
      mediaItemId: item.mediaItemId,
      created,
      changed,
      deleted: [],
      removed: remove ? item : null,
      alsoRemoved: others.map(removedItemOf),
      shared: [] as SharedFinish[],
      list: changedList ? { id: item.listId, removeWhenFinished: list.removeWhenFinished } : null,
    };
  });
  undo.shared = await finishSharedFromWatches(userId, [{ mediaItemId: undo.mediaItemId, day: choice.day }]);
  const [media] = await db
    .select({ ...titleColumns, mediaType: mediaItems.mediaType })
    .from(mediaItems)
    .where(eq(mediaItems.id, undo.mediaItemId));
  return { title: media ? formatTitle(media) : "Öge", mediaType: media?.mediaType ?? "other", removed: undo.removed !== null, alsoLeft, undo };
}

/**
 * Takes a mark off ("İşareti kaldır"): every diary row of the person for the item goes, since the item
 * no longer counts as finished. Hands them back for "Geri al", with how many there were.
 */
export async function unfinish(userId: string, mediaItemId: string): Promise<{ title: string; count: number; undo: FinishUndo }> {
  if (!isUuid(mediaItemId)) throw new AppError("İşaret bulunamadı.");
  const deleted = await db
    .delete(diaryEntries)
    .where(and(eq(diaryEntries.userId, userId), eq(diaryEntries.mediaItemId, mediaItemId)))
    .returning();
  if (deleted.length === 0) throw new AppError("İşaret bulunamadı.");
  const [media] = await db.select(titleColumns).from(mediaItems).where(eq(mediaItems.id, mediaItemId));
  return {
    title: media ? formatTitle(media) : "Öge",
    count: deleted.length,
    undo: { mediaItemId, created: null, changed: null, deleted: deleted.map(snapshotOf), removed: null, alsoRemoved: [], shared: [], list: null },
  };
}

/**
 * "Geri al" after a mark or its removal: the item back on its list, what the list remembered, the diary
 * as it was. The data comes back from the browser, which is fine: it only touches the person's own rows
 * and lists, with values they could set themselves.
 */
export async function undoFinish(userId: string, undo: FinishUndo): Promise<void> {
  if (undo.removed) await restoreListItem(userId, undo.removed);
  await restoreListItems(userId, undo.alsoRemoved);
  await undoSharedFinishes(userId, undo.shared);
  if (undo.list) {
    await requireOwnList(userId, undo.list.id);
    await db.update(lists).set({ removeWhenFinished: undo.list.removeWhenFinished }).where(eq(lists.id, undo.list.id));
  }
  const own = (id: string) => and(eq(diaryEntries.id, id), eq(diaryEntries.userId, userId), eq(diaryEntries.mediaItemId, undo.mediaItemId));
  if (undo.created) await db.delete(diaryEntries).where(own(undo.created));
  if (undo.changed) await db.update(diaryEntries).set({ watchedOn: undo.changed.watchedOn }).where(own(undo.changed.id));
  await restoreDiaryEntries(
    userId,
    undo.deleted.filter((snapshot) => snapshot.mediaItemId === undo.mediaItemId),
  );
}

export async function updateListItemNote(userId: string, itemId: string, note: string | null): Promise<void> {
  const item = await requireOwnItem(userId, itemId);
  await db.update(listItems).set({ note }).where(eq(listItems.id, item.id));
}

/** Moves an item to another day (a "watched" diary filled in later). */
export async function updateListItemDate(userId: string, itemId: string, addedAt: Date): Promise<void> {
  const item = await requireOwnItem(userId, itemId);
  await db.update(listItems).set({ addedAt }).where(eq(listItems.id, item.id));
}

/** Rewrites the order in one statement; the request must name exactly the list's items. */
export async function reorderListItems(userId: string, listId: string, orderedIds: string[]): Promise<void> {
  await db.transaction(async (tx) => {
    await lockOwnList(tx, userId, listId);
    const current = await tx.select({ id: listItems.id }).from(listItems).where(eq(listItems.listId, listId));
    if (!isSameItemSet(current.map((row) => row.id), orderedIds)) {
      throw new AppError("Liste bu sırada değişmiş. Sayfayı yenileyip tekrar dene.");
    }
    if (orderedIds.length === 0) return;
    const rows = sql.join(
      orderedIds.map((id, position) => sql`(${id}::uuid, ${position}::int)`),
      sql`, `,
    );
    await tx.execute(sql`
      update list_items as li set position = v.position
      from (values ${rows}) as v(id, position)
      where li.id = v.id and li.list_id = ${listId}::uuid
    `);
    await touch(tx, listId);
  });
}

/**
 * Saves the places of the person's lists, in this order. Raw SQL: a list's place is not a change to the
 * list ("Son değişen" stays as it was).
 */
async function writePositions(tx: Transaction, userId: string, orderedIds: readonly string[]) {
  if (orderedIds.length === 0) return;
  const rows = sql.join(
    orderedIds.map((id, position) => sql`(${id}::uuid, ${position}::int)`),
    sql`, `,
  );
  await tx.execute(sql`
    update lists as l set position = v.position
    from (values ${rows}) as v(id, position)
    where l.id = v.id and l.owner_id = ${userId}
  `);
}

/**
 * How "Listelerim" orders the person's lists. Ordering by hand for the first time keeps the lists where
 * they were shown until then.
 */
export async function setListsOrder(userId: string, order: ListsOrder): Promise<void> {
  await db.transaction(async (tx) => {
    const [user] = await tx.select({ order: users.listsOrder }).from(users).where(eq(users.id, userId)).for("update");
    if (!user) throw new AppError("Hesap bulunamadı.");
    if (order === "manual" && user.order !== "manual") {
      const rows = await tx
        .select({ id: lists.id, title: lists.title, position: lists.position, createdAt: lists.createdAt, updatedAt: lists.updatedAt })
        .from(lists)
        .where(eq(lists.ownerId, userId));
      if (rows.every((row) => row.position === null)) {
        await writePositions(tx, userId, orderLists(rows, user.order).map((row) => row.id));
      }
    }
    await tx.update(users).set({ listsOrder: order }).where(eq(users.id, userId));
  });
}

/** The lists outside the archive, dragged into this order (it becomes the person's order). */
export async function reorderLists(userId: string, orderedIds: string[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    const current = await tx
      .select({ id: lists.id })
      .from(lists)
      .where(and(eq(lists.ownerId, userId), isNull(lists.archivedAt)));
    if (!isSameItemSet(current.map((row) => row.id), orderedIds)) {
      throw new AppError("Listelerin bu sırada değişmiş. Sayfayı yenileyip tekrar dene.");
    }
    await writePositions(tx, userId, orderedIds);
    await tx.update(users).set({ listsOrder: "manual" }).where(eq(users.id, userId));
  });
}
