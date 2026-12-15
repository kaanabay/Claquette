import "server-only";
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { db, type Executor } from "@/db";
import { diaryEntries, lists, mediaItems } from "@/db/schema";
import { AppError, type BatchResult } from "@/lib/action-state";
import { isUuid } from "@/lib/utils";
import { titleColumns } from "@/modules/media/columns";
import { resolveMediaItem, type MediaInput } from "@/modules/media/service";
import { formatTitle } from "@/modules/media/titles";
import { removeWatchedFromLists, type ListRemoval } from "@/modules/lists/watched";
import { finishSharedFromWatches, type SharedFinish } from "@/modules/entries/from-diary";
import { isRewatch, type DiarySnapshot } from "./domain";

/**
 * What a person writes for a day in the diary (`day` null: finished, date unknown). `isPrivate` counts
 * only for a row without a list.
 */
export type DiaryFields = { day: string | null; rating: number | null; rewatch: boolean; note: string | null; isPrivate: boolean };

const notFound = () => new AppError("Kayıt bulunamadı.");

/** The days the person has rows for the item before `day` (for the rewatch flag). */
async function earlierDays(executor: Executor, userId: string, mediaItemId: string, day: string | null): Promise<string[]> {
  if (day === null) return [];
  const rows = await executor
    .select({ day: diaryEntries.watchedOn })
    .from(diaryEntries)
    .where(
      and(eq(diaryEntries.userId, userId), eq(diaryEntries.mediaItemId, mediaItemId), isNotNull(diaryEntries.watchedOn), lt(diaryEntries.watchedOn, day)),
    );
  return rows.flatMap((row) => (row.day ? [row.day] : []));
}

/**
 * "Günlüğe ekle": each picked item gets a row on the day, on its own (one failure doesn't stop the rest).
 * A rating and a note go with a single item only. An item the person logged before that day is a rewatch.
 * Lists of theirs that ask for it let go of what was logged (`removed`), and their shared lists count it
 * finished for them (`shared`).
 */
export async function addDiaryEntries(
  userId: string,
  items: { key: string; label: string; media: MediaInput }[],
  fields: DiaryFields,
): Promise<BatchResult & { removed: ListRemoval[]; shared: SharedFinish[] }> {
  const result: BatchResult = { added: [], ids: [], failed: [] };
  const logged: string[] = [];
  const single = items.length === 1;
  for (const item of items) {
    try {
      const media = await resolveMediaItem(item.media, userId);
      const before = await earlierDays(db, userId, media.id, fields.day);
      const [row] = await db
        .insert(diaryEntries)
        .values({
          userId,
          mediaItemId: media.id,
          watchedOn: fields.day,
          rating: single ? fields.rating : null,
          rewatch: isRewatch(fields.rewatch, before, fields.day),
          note: single ? fields.note : null,
          isPrivate: fields.isPrivate,
        })
        .returning({ id: diaryEntries.id });
      result.ids.push(row.id);
      result.added.push(item.key);
      logged.push(media.id);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      result.failed.push({ key: item.key, label: item.label, message: error.message });
    }
  }
  const watches = logged.map((mediaItemId) => ({ mediaItemId, day: fields.day }));
  const removed = await removeWatchedFromLists(db, userId, watches);
  const shared = await finishSharedFromWatches(userId, watches);
  return { ...result, removed, shared };
}

async function requireOwnEntry(userId: string, entryId: string) {
  if (!isUuid(entryId)) throw notFound();
  const [row] = await db.select().from(diaryEntries).where(eq(diaryEntries.id, entryId)).limit(1);
  if (!row || row.userId !== userId) throw notFound();
  return row;
}

/** Changes a row's day, rating, rewatch flag and note; its own visibility only when no list decides it. */
export async function updateDiaryEntry(userId: string, entryId: string, fields: DiaryFields): Promise<void> {
  const row = await requireOwnEntry(userId, entryId);
  await db
    .update(diaryEntries)
    .set({
      watchedOn: fields.day,
      rating: fields.rating,
      rewatch: fields.rewatch,
      note: fields.note,
      ...(row.listId === null ? { isPrivate: fields.isPrivate } : {}),
    })
    .where(eq(diaryEntries.id, row.id));
}

export const snapshotOf = (row: typeof diaryEntries.$inferSelect): DiarySnapshot => ({
  id: row.id,
  mediaItemId: row.mediaItemId,
  watchedOn: row.watchedOn,
  rating: row.rating,
  rewatch: row.rewatch,
  note: row.note,
  listId: row.listId,
  isPrivate: row.isPrivate,
  createdAt: row.createdAt,
});

async function titleOf(mediaItemId: string): Promise<string> {
  const [media] = await db.select(titleColumns).from(mediaItems).where(eq(mediaItems.id, mediaItemId));
  return media ? formatTitle(media) : "Öge";
}

/** Deletes a row and hands it back for "Geri al". */
export async function deleteDiaryEntry(userId: string, entryId: string): Promise<{ title: string; snapshot: DiarySnapshot }> {
  const row = await requireOwnEntry(userId, entryId);
  await db.delete(diaryEntries).where(eq(diaryEntries.id, row.id));
  return { title: await titleOf(row.mediaItemId), snapshot: snapshotOf(row) };
}

/**
 * Puts deleted rows back as they were ("Geri al"). The data comes back from the browser, which is fine:
 * it only ever writes the person's own rows, with values they could set; a list it names must be theirs.
 */
export async function restoreDiaryEntries(userId: string, snapshots: readonly DiarySnapshot[], executor: Executor = db): Promise<void> {
  if (snapshots.length === 0) return;
  const listIds = [...new Set(snapshots.flatMap((snapshot) => (snapshot.listId ? [snapshot.listId] : [])))];
  const owned = listIds.length
    ? new Set(
        (
          await executor
            .select({ id: lists.id })
            .from(lists)
            .where(and(inArray(lists.id, listIds), eq(lists.ownerId, userId)))
        ).map((list) => list.id),
      )
    : new Set<string>();
  await executor
    .insert(diaryEntries)
    .values(
      snapshots.map((snapshot) => ({
        ...snapshot,
        userId,
        listId: snapshot.listId && owned.has(snapshot.listId) ? snapshot.listId : null,
      })),
    )
    .onConflictDoNothing();
}

/**
 * The person's rows for a catalog item, newest day first and those without a day last (the first is the
 * one an "İzledim" mark shows).
 */
export async function entriesFor(executor: Executor, userId: string, mediaItemId: string) {
  return executor
    .select()
    .from(diaryEntries)
    .where(and(eq(diaryEntries.userId, userId), eq(diaryEntries.mediaItemId, mediaItemId)))
    .orderBy(sql`${diaryEntries.watchedOn} desc nulls last`, sql`${diaryEntries.createdAt} desc`);
}
