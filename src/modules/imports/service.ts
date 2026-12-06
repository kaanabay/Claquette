import "server-only";
import { and, count, desc, eq, inArray, max, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { diaryEntries, imports, listItems, lists, mediaItems, type ImportCandidate, type ImportChange } from "@/db/schema";
import { AppError } from "@/lib/action-state";
import { isUuid } from "@/lib/utils";
import { MAX_LIST_ITEMS } from "@/modules/lists/domain";
import { resolveMediaItem } from "@/modules/media/service";
import { formatTitle } from "@/modules/media/titles";
import { describeUpdate, planTitle, type ExistingRow, type ImportSource, type SourceWatch, type TitlePlan } from "./domain";
import { matchesFor } from "./match";

// Writing an import: the matched titles' watches into the diary (merged as planTitle says), the lists
// the person picked into private personal lists. Each run is an `imports` row: what it created carries
// its id and what it changed is kept as it was, so "Geri al" undoes it. A closed page leaves the run
// "running"; the same file uploaded again continues it (rows it wrote are found by their import keys).
// The shared lists are never touched, and nothing here notifies anyone.

export type ApplyTitle = { key: string; watches: SourceWatch[] };

const notFound = () => new AppError("Aktarım bulunamadı.");

/** The person's running import of this source (continued), or a new one. */
export async function startImport(userId: string, source: ImportSource): Promise<string> {
  const [running] = await db
    .select({ id: imports.id })
    .from(imports)
    .where(and(eq(imports.userId, userId), eq(imports.source, source), eq(imports.status, "running")))
    .orderBy(desc(imports.createdAt))
    .limit(1);
  if (running) return running.id;
  const [created] = await db.insert(imports).values({ userId, source }).returning({ id: imports.id });
  return created.id;
}

async function requireRunning(userId: string, importId: string) {
  if (!isUuid(importId)) throw notFound();
  const [row] = await db.select({ userId: imports.userId, source: imports.source, status: imports.status }).from(imports).where(eq(imports.id, importId));
  if (!row || row.userId !== userId) throw notFound();
  if (row.status !== "running") throw new AppError("Bu aktarım bitmiş; dosyayı yeniden yükleyip baştan başla.");
  return row;
}

/**
 * Marks the run done. A run that wrote nothing (the same file again) leaves no trace: there is nothing to undo.
 * Says whether the run was kept.
 */
export async function finishImport(userId: string, importId: string): Promise<boolean> {
  await requireRunning(userId, importId);
  return db.transaction(async (tx) => {
    const [run] = await tx
      .select({ added: imports.added, updated: imports.updated, listItems: imports.listItems, changes: imports.changes })
      .from(imports)
      .where(eq(imports.id, importId))
      .for("update");
    const [row] = await tx.select({ id: diaryEntries.id }).from(diaryEntries).where(eq(diaryEntries.importId, importId)).limit(1);
    const [list] = await tx.select({ id: lists.id }).from(lists).where(eq(lists.importId, importId)).limit(1);
    const wroteNothing = run && run.added === 0 && run.updated === 0 && run.listItems === 0 && run.changes.length === 0;
    if (wroteNothing && !row && !list) {
      await tx.delete(imports).where(eq(imports.id, importId));
      return false;
    }
    await tx.update(imports).set({ status: "done", finishedAt: new Date() }).where(eq(imports.id, importId));
    return true;
  });
}

/** Catalog ids of matched titles already in the catalog (by source and external id). */
async function catalogIds(choices: readonly ImportCandidate[]): Promise<Map<string, string>> {
  if (choices.length === 0) return new Map();
  const rows = await db
    .select({ id: mediaItems.id, source: mediaItems.source, externalId: mediaItems.externalId })
    .from(mediaItems)
    .where(or(...choices.map((choice) => and(eq(mediaItems.source, choice.provider), eq(mediaItems.externalId, choice.externalId)))));
  return new Map(rows.map((row) => [`${row.source}:${row.externalId}`, row.id]));
}

type StoredRow = ExistingRow & { importId: string | null };

async function rowsOf(userId: string, mediaItemIds: readonly string[]): Promise<Map<string, StoredRow[]>> {
  const byItem = new Map<string, StoredRow[]>();
  if (mediaItemIds.length === 0) return byItem;
  const rows = await db
    .select({
      id: diaryEntries.id,
      mediaItemId: diaryEntries.mediaItemId,
      day: diaryEntries.watchedOn,
      rating: diaryEntries.rating,
      rewatch: diaryEntries.rewatch,
      note: diaryEntries.note,
      importKey: diaryEntries.importKey,
      importId: diaryEntries.importId,
    })
    .from(diaryEntries)
    .where(and(eq(diaryEntries.userId, userId), inArray(diaryEntries.mediaItemId, [...mediaItemIds])));
  for (const { mediaItemId, ...row } of rows) byItem.set(mediaItemId, [...(byItem.get(mediaItemId) ?? []), row]);
  return byItem;
}

export type ImportPreview = {
  /** New diary rows. */
  added: number;
  /** Existing rows whose day, rating, note or rewatch mark changes. */
  updated: number;
  /** Titles left out (not matched). */
  skipped: number;
  /** What changes on existing rows, a few to show. */
  changes: { title: string; lines: string[] }[];
};

const keyOf = (choice: ImportCandidate) => `${choice.provider}:${choice.externalId}`;
const countsAsUpdate = (plan: TitlePlan) => plan.updates.filter((update) => update.fields.length > 0);

/** What writing these titles would do, without writing anything or asking any source. */
export async function previewTitles(userId: string, source: ImportSource, titles: readonly ApplyTitle[]): Promise<ImportPreview> {
  const matches = await matchesFor(userId, source, titles.map((title) => title.key));
  const ids = await catalogIds([...matches.values()]);
  const existing = await rowsOf(userId, [...ids.values()]);
  const preview: ImportPreview = { added: 0, updated: 0, skipped: 0, changes: [] };
  for (const title of titles) {
    const choice = matches.get(title.key);
    if (!choice) {
      preview.skipped += 1;
      continue;
    }
    const id = ids.get(keyOf(choice));
    const plan = planTitle(title.watches, id ? (existing.get(id) ?? []) : []);
    const updates = countsAsUpdate(plan);
    preview.added += plan.inserts.length;
    preview.updated += updates.length;
    for (const update of updates) {
      preview.changes.push({ title: formatTitle({ title: choice.title, originalTitle: choice.originalTitle, internationalTitle: null, seasonNumber: null }), lines: describeUpdate(update) });
    }
  }
  return preview;
}

/** Runs `work` over `items`, at most `limit` at a time. */
async function eachLimit<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

const snapshotOf = (row: StoredRow): ImportChange => ({
  id: row.id,
  watchedOn: row.day,
  rating: row.rating,
  rewatch: row.rewatch,
  note: row.note,
  importId: row.importId,
  importKey: row.importKey,
});

export type ApplyResult = { added: number; updated: number; failed: { key: string; message: string }[] };

/**
 * Writes matched titles into the diary. A title new to the catalog is fetched from its source once
 * (then everyone reuses it). New rows follow `isPrivate`; changed rows keep their visibility and list.
 */
export async function applyTitles(userId: string, importId: string, titles: readonly ApplyTitle[], isPrivate: boolean): Promise<ApplyResult> {
  const run = await requireRunning(userId, importId);
  const matches = await matchesFor(userId, run.source, titles.map((title) => title.key));
  const result: ApplyResult = { added: 0, updated: 0, failed: [] };
  const resolved = new Map<string, string>();
  await eachLimit(
    titles.filter((title) => matches.has(title.key)),
    4,
    async (title) => {
      const choice = matches.get(title.key)!;
      try {
        const media = await resolveMediaItem({ kind: "external", provider: choice.provider, externalId: choice.externalId, mediaType: choice.mediaType }, userId);
        resolved.set(title.key, media.id);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        result.failed.push({ key: title.key, message: error.message });
      }
    },
  );

  const existing = await rowsOf(userId, [...resolved.values()]);
  const changes: ImportChange[] = [];
  await db.transaction(async (tx) => {
    for (const title of titles) {
      const mediaItemId = resolved.get(title.key);
      if (!mediaItemId) continue;
      const rows = existing.get(mediaItemId) ?? [];
      const plan = planTitle(title.watches, rows);
      if (plan.inserts.length > 0) {
        const inserted = await tx
          .insert(diaryEntries)
          .values(
            plan.inserts.map((watch) => ({
              userId,
              mediaItemId,
              watchedOn: watch.day,
              rating: watch.rating,
              rewatch: watch.rewatch,
              note: watch.note,
              isPrivate,
              importId,
              importKey: watch.key,
            })),
          )
          .onConflictDoNothing({ target: [diaryEntries.userId, diaryEntries.importKey], where: sql`${diaryEntries.importKey} is not null` })
          .returning({ id: diaryEntries.id });
        result.added += inserted.length;
      }
      for (const update of plan.updates) {
        const row = rows.find((candidate) => candidate.id === update.row.id)!;
        // A row this run wrote or changed already is undone with it; any other is kept as it was.
        if (row.importId !== importId) changes.push(snapshotOf(row));
        await tx
          .update(diaryEntries)
          .set({
            ...(update.set.day !== undefined ? { watchedOn: update.set.day } : {}),
            ...(update.set.rating !== undefined ? { rating: update.set.rating } : {}),
            ...(update.set.note !== undefined ? { note: update.set.note } : {}),
            ...(update.set.rewatch !== undefined ? { rewatch: update.set.rewatch } : {}),
            ...(update.set.importKey !== undefined ? { importKey: update.set.importKey } : {}),
            importId,
          })
          .where(and(eq(diaryEntries.id, row.id), eq(diaryEntries.userId, userId)));
        if (update.fields.length > 0) result.updated += 1;
      }
    }
    await tx
      .update(imports)
      .set({
        added: sql`${imports.added} + ${result.added}`,
        updated: sql`${imports.updated} + ${result.updated}`,
        changes: sql`${imports.changes} || ${JSON.stringify(changes)}::jsonb`,
      })
      .where(eq(imports.id, importId));
  });
  return result;
}

export type ImportListSpec = { key: string; title: string; description: string | null };
export type ApplyListResult = { added: number; full: number; failed: { key: string; message: string }[] };

/**
 * Puts matched titles on the person's private list for an exported list: the one an import made for it
 * before (same key), else a new one. Titles already there stay where they are; a note the source has wins.
 */
export async function applyList(userId: string, importId: string, spec: ImportListSpec, items: readonly { titleKey: string; note: string | null }[]): Promise<ApplyListResult> {
  const run = await requireRunning(userId, importId);
  const matches = await matchesFor(userId, run.source, items.map((item) => item.titleKey));
  const result: ApplyListResult = { added: 0, full: 0, failed: [] };
  const ids = new Map<string, string>();
  await eachLimit(
    [...new Set(items.map((item) => item.titleKey))].filter((key) => matches.has(key)),
    4,
    async (key) => {
      const choice = matches.get(key)!;
      try {
        const media = await resolveMediaItem({ kind: "external", provider: choice.provider, externalId: choice.externalId, mediaType: choice.mediaType }, userId);
        ids.set(key, media.id);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        result.failed.push({ key, message: error.message });
      }
    },
  );
  // In the export's order (resolving ran in parallel).
  const resolved = items.flatMap((item) => {
    const mediaItemId = ids.get(item.titleKey);
    return mediaItemId ? [{ mediaItemId, note: item.note }] : [];
  });

  await db.transaction(async (tx) => {
    await tx
      .insert(lists)
      .values({ ownerId: userId, title: spec.title.slice(0, 200), description: spec.description?.slice(0, 500) ?? null, visibility: "private", isRanked: false, importId, importKey: spec.key })
      .onConflictDoNothing({ target: [lists.ownerId, lists.importKey], where: sql`${lists.importKey} is not null` });
    const [list] = await tx.select({ id: lists.id }).from(lists).where(and(eq(lists.ownerId, userId), eq(lists.importKey, spec.key))).for("update");
    if (!list) throw new AppError("Liste açılamadı.");
    const [{ total, last }] = await tx.select({ total: count(), last: max(listItems.position) }).from(listItems).where(eq(listItems.listId, list.id));
    const present = new Map(
      resolved.length === 0
        ? []
        : (
            await tx
              .select({ id: listItems.id, mediaItemId: listItems.mediaItemId, note: listItems.note })
              .from(listItems)
              .where(and(eq(listItems.listId, list.id), inArray(listItems.mediaItemId, resolved.map((item) => item.mediaItemId))))
          ).map((row) => [row.mediaItemId, row] as const),
    );
    let size = total;
    let position = (last ?? -1) + 1;
    for (const item of resolved) {
      const known = present.get(item.mediaItemId);
      if (known) {
        if (item.note && item.note !== known.note) await tx.update(listItems).set({ note: item.note.slice(0, 500) }).where(eq(listItems.id, known.id));
        continue;
      }
      if (size >= MAX_LIST_ITEMS) {
        result.full += 1;
        continue;
      }
      const inserted = await tx
        .insert(listItems)
        .values({ listId: list.id, mediaItemId: item.mediaItemId, position, note: item.note?.slice(0, 500) ?? null })
        .onConflictDoNothing({ target: [listItems.listId, listItems.mediaItemId] })
        .returning({ id: listItems.id });
      if (inserted.length > 0) {
        present.set(item.mediaItemId, { id: inserted[0].id, mediaItemId: item.mediaItemId, note: item.note });
        size += 1;
        position += 1;
        result.added += 1;
      }
    }
    await tx.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, list.id));
    await tx.update(imports).set({ listItems: sql`${imports.listItems} + ${result.added}` }).where(eq(imports.id, importId));
  });
  return result;
}

export type UndoResult = { deleted: number; restored: number; lists: number };

/**
 * "Geri al": the rows the import wrote go, the rows it changed get their old values back (unless a later
 * import changed them since), and the lists it made are deleted. Items it added to a list an earlier
 * import made stay.
 */
export async function undoImport(userId: string, importId: string): Promise<UndoResult> {
  if (!isUuid(importId)) throw notFound();
  const [run] = await db.select().from(imports).where(eq(imports.id, importId));
  if (!run || run.userId !== userId) throw notFound();
  if (run.status === "undone") throw new AppError("Bu aktarım zaten geri alındı.");
  return db.transaction(async (tx) => {
    const changed = run.changes.map((change) => change.id);
    let restored = 0;
    for (const change of run.changes) {
      const rows = await tx
        .update(diaryEntries)
        .set({ watchedOn: change.watchedOn, rating: change.rating, rewatch: change.rewatch, note: change.note, importId: change.importId, importKey: change.importKey })
        .where(and(eq(diaryEntries.id, change.id), eq(diaryEntries.userId, userId), eq(diaryEntries.importId, importId)))
        .returning({ id: diaryEntries.id });
      restored += rows.length;
    }
    const deleted = await tx
      .delete(diaryEntries)
      .where(and(eq(diaryEntries.userId, userId), eq(diaryEntries.importId, importId), changed.length > 0 ? notInArray(diaryEntries.id, changed) : undefined))
      .returning({ id: diaryEntries.id });
    const removedLists = await tx
      .delete(lists)
      .where(and(eq(lists.ownerId, userId), eq(lists.importId, importId)))
      .returning({ id: lists.id });
    await tx.update(imports).set({ status: "undone", finishedAt: run.finishedAt ?? new Date() }).where(eq(imports.id, importId));
    return { deleted: deleted.length, restored, lists: removedLists.length };
  });
}
