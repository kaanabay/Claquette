import "server-only";
import { and, count, desc, eq, inArray, max, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { diaryEntries, importLinks, imports, listItems, lists, mediaItems, type ImportCandidate, type ImportChange, type ImportEffect, type ImportLinkChange, type ImportSeen } from "@/db/schema";
import { AppError } from "@/lib/action-state";
import { isUuid } from "@/lib/utils";
import { MAX_LIST_ITEMS } from "@/modules/lists/domain";
import { restoreListItems } from "@/modules/lists/service";
import { removedItemOf, removeWatchedFromLists, watchedListItems, type Watch } from "@/modules/lists/watched";
import { finishSharedFromWatches, sharedToFinish, undoSharedFinishes } from "@/modules/entries/from-diary";
import { resolveMediaItem } from "@/modules/media/service";
import { formatTitle } from "@/modules/media/titles";
import { describeConflict, describeUpdate, planTitle, sourceOfKey, type ExistingRow, type ImportSource, type SourceWatch, type WatchLink } from "./domain";
import { matchesFor } from "./match";

// Writing an import: the matched titles' watches into the diary (merged as planTitle says), the lists
// the person picked into private personal lists. Each run is an `imports` row: what it created carries
// its id and what it changed is kept as it was (rows and import links), so "Geri al" undoes it. A closed
// page leaves the run "running"; the same file uploaded again continues it (rows it wrote are found by
// their links). Every watch brought is linked to its row (import_links): a later export of the same site
// brings only what is new or changed there, and never what the person deleted here.
// Nothing is added to shared lists; a new watch counts there as any watch does (entries/from-diary.ts),
// and only that notifies anyone.

export type ApplyTitle = { key: string; watches: SourceWatch[] };

const notFound = () => new AppError("Aktarım bulunamadı.");

/** The person's running import of this source from a file (continued), or a new one. */
export async function startImport(userId: string, source: ImportSource): Promise<string> {
  const [running] = await db
    .select({ id: imports.id })
    .from(imports)
    .where(and(eq(imports.userId, userId), eq(imports.source, source), eq(imports.status, "running"), eq(imports.automatic, false)))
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
  const holding = await db
    .select({ entryId: importLinks.entryId, key: importLinks.key })
    .from(importLinks)
    .innerJoin(diaryEntries, eq(diaryEntries.id, importLinks.entryId))
    .where(and(eq(importLinks.userId, userId), eq(importLinks.merged, false), inArray(diaryEntries.mediaItemId, [...mediaItemIds])));
  const sources = new Map<string, Set<ImportSource>>();
  for (const link of holding) sources.set(link.entryId, (sources.get(link.entryId) ?? new Set()).add(sourceOfKey(link.key)));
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
  for (const { mediaItemId, ...row } of rows) {
    const held = sources.get(row.id) ?? new Set<ImportSource>();
    if (row.importKey) held.add(sourceOfKey(row.importKey));
    byItem.set(mediaItemId, [...(byItem.get(mediaItemId) ?? []), { ...row, sources: [...held] }]);
  }
  return byItem;
}

type StoredLink = WatchLink & { importId: string | null };

/** The links of these watch keys, by key. */
async function linksOf(userId: string, keys: readonly string[]): Promise<Map<string, StoredLink>> {
  if (keys.length === 0) return new Map();
  const rows = await db
    .select({ key: importLinks.key, entryId: importLinks.entryId, merged: importLinks.merged, seen: importLinks.seen, importId: importLinks.importId })
    .from(importLinks)
    .where(and(eq(importLinks.userId, userId), inArray(importLinks.key, [...keys])));
  return new Map(rows.map(({ key, ...link }) => [key, link]));
}

const sameSeen = (a: ImportSeen | null, b: ImportSeen) => a !== null && a.day === b.day && a.rating === b.rating && a.rewatch === b.rewatch && a.note === b.note;

const watchKeys = (titles: readonly ApplyTitle[]) => titles.flatMap((title) => title.watches.map((watch) => watch.key));

export type ImportPreview = {
  /** New diary rows. */
  added: number;
  /** Existing rows whose day, rating, note or rewatch mark changes (conflicts apart). */
  updated: number;
  /** Titles left out (not matched). */
  skipped: number;
  /** Watches an earlier import brought whose rows the person deleted: they stay away. */
  dismissed: number;
  /** What changes on existing rows. */
  changes: { title: string; lines: string[] }[];
  /** Watches Claquette has other values for: the person picks which win (by watch key). */
  conflicts: { key: string; title: string; lines: string[] }[];
  /** Items new rows take off the person's lists that ask for it (`lists.remove_watched`), and those lists. */
  leaving: number;
  leavingLists: string[];
  /** Shared list items new rows finish for the person (`entries/from-diary.ts`), and those lists. */
  finishing: number;
  finishingLists: string[];
};

const keyOf = (choice: ImportCandidate) => `${choice.provider}:${choice.externalId}`;
const nameOf = (choice: ImportCandidate) => formatTitle({ title: choice.title, originalTitle: choice.originalTitle, internationalTitle: null, seasonNumber: choice.seasonNumber ?? null });

/**
 * What writing these titles would do, without writing anything or asking any source. Conflicts are
 * counted as the source winning them; the page asks the person about each.
 */
export async function previewTitles(userId: string, source: ImportSource, titles: readonly ApplyTitle[]): Promise<ImportPreview> {
  const matches = await matchesFor(userId, source, titles.map((title) => title.key));
  const ids = await catalogIds([...matches.values()]);
  const existing = await rowsOf(userId, [...ids.values()]);
  const links = await linksOf(userId, watchKeys(titles));
  const preview: ImportPreview = { added: 0, updated: 0, skipped: 0, dismissed: 0, changes: [], conflicts: [], leaving: 0, leavingLists: [], finishing: 0, finishingLists: [] };
  const watched: Watch[] = [];
  for (const title of titles) {
    const choice = matches.get(title.key);
    if (!choice) {
      preview.skipped += 1;
      continue;
    }
    const id = ids.get(keyOf(choice));
    const watches = title.watches.map((watch) => ({ ...watch, keep: false }));
    const plan = planTitle(source, watches, id ? (existing.get(id) ?? []) : [], links);
    preview.added += plan.inserts.length;
    preview.dismissed += plan.dismissed.length;
    if (id) watched.push(...plan.inserts.map((watch) => ({ mediaItemId: id, day: watch.day })));
    for (const update of plan.updates) {
      const lines = describeUpdate(update);
      if (lines.length === 0) continue;
      preview.updated += 1;
      preview.changes.push({ title: nameOf(choice), lines });
    }
    for (const conflict of plan.conflicts) preview.conflicts.push({ key: conflict.key, title: nameOf(choice), lines: describeConflict(conflict) });
  }
  const leaving = await watchedListItems(db, userId, watched);
  preview.leaving = leaving.length;
  preview.leavingLists = [...new Set(leaving.map((removal) => removal.listTitle))];
  const finishing = await sharedToFinish(userId, watched);
  preview.finishing = finishing.length;
  preview.finishingLists = [...new Set(finishing.map((pick) => pick.challengeTitle))];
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

/** `removed`: items the new rows took off the person's lists that ask for it; `finished`: shared list items they finished. */
export type ApplyResult = { added: number; updated: number; removed: number; finished: number; failed: { key: string; message: string }[] };

/**
 * Writes matched titles into the diary. A title new to the catalog is fetched from its source once
 * (then everyone reuses it). New rows follow `isPrivate`; changed rows keep their visibility and list.
 * Each watch's link is written too: what it was before is kept on the run, for "Geri al". New rows take
 * their items off the person's lists that ask for it (`lists/watched.ts`) and finish them in the shared lists
 * they take part in (`entries/from-diary.ts`); the run keeps both, to put back.
 */
export async function applyTitles(userId: string, importId: string, titles: readonly ApplyTitle[], isPrivate: boolean): Promise<ApplyResult> {
  const run = await requireRunning(userId, importId);
  const matches = await matchesFor(userId, run.source, titles.map((title) => title.key));
  const result: ApplyResult = { added: 0, updated: 0, removed: 0, finished: 0, failed: [] };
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
  const links = await linksOf(userId, watchKeys(titles));
  const changes: ImportChange[] = [];
  const linkChanges: ImportLinkChange[] = [];
  const watched: Watch[] = [];
  await db.transaction(async (tx) => {
    const linkRows: (typeof importLinks.$inferInsert)[] = [];
    for (const title of titles) {
      const mediaItemId = resolved.get(title.key);
      if (!mediaItemId) continue;
      const rows = existing.get(mediaItemId) ?? [];
      const plan = planTitle(run.source, title.watches, rows, links);
      const insertedIds = new Map<string, string>();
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
          .returning({ id: diaryEntries.id, importKey: diaryEntries.importKey });
        result.added += inserted.length;
        for (const row of inserted) insertedIds.set(row.importKey!, row.id);
        const days = new Map(plan.inserts.map((watch) => [watch.key, watch.day]));
        watched.push(...inserted.map((row) => ({ mediaItemId, day: days.get(row.importKey!) ?? null })));
        // Written meanwhile by another tab: the row with that key is the one.
        const missing = plan.inserts.map((watch) => watch.key).filter((key) => !insertedIds.has(key));
        if (missing.length > 0) {
          const found = await tx
            .select({ id: diaryEntries.id, importKey: diaryEntries.importKey })
            .from(diaryEntries)
            .where(and(eq(diaryEntries.userId, userId), inArray(diaryEntries.importKey, missing)));
          for (const row of found) insertedIds.set(row.importKey!, row.id);
        }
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
      for (const write of plan.links) {
        const entryId = write.entryId ?? insertedIds.get(write.insertKey!);
        if (!entryId) continue;
        const before = links.get(write.key);
        if (before && before.entryId === entryId && before.merged === write.merged && sameSeen(before.seen, write.seen)) continue;
        if (before?.importId !== importId) {
          linkChanges.push({ key: write.key, before: before ? { entryId: before.entryId, merged: before.merged, seen: before.seen, importId: before.importId } : null });
        }
        linkRows.push({ userId, key: write.key, entryId, merged: write.merged, seen: write.seen, importId });
      }
    }
    if (linkRows.length > 0) {
      await tx
        .insert(importLinks)
        .values(linkRows)
        .onConflictDoUpdate({
          target: [importLinks.userId, importLinks.key],
          set: { entryId: sql`excluded.entry_id`, merged: sql`excluded.merged`, seen: sql`excluded.seen`, importId: sql`excluded.import_id`, updatedAt: new Date() },
        });
    }
    const removals = await removeWatchedFromLists(tx, userId, watched);
    result.removed = removals.length;
    const effects: ImportEffect[] = removals.map((removal) => ({ kind: "list_item", item: { ...removedItemOf(removal), addedAt: removal.addedAt.toISOString() } }));
    await tx
      .update(imports)
      .set({
        added: sql`${imports.added} + ${result.added}`,
        updated: sql`${imports.updated} + ${result.updated}`,
        changes: sql`${imports.changes} || ${JSON.stringify(changes)}::jsonb`,
        linkChanges: sql`${imports.linkChanges} || ${JSON.stringify(linkChanges)}::jsonb`,
        effects: sql`${imports.effects} || ${JSON.stringify(effects)}::jsonb`,
      })
      .where(eq(imports.id, importId));
  });
  const finished = await finishSharedFromWatches(userId, watched);
  result.finished = finished.length;
  if (finished.length > 0) {
    const effects: ImportEffect[] = finished.map(({ entryId, previous, leftPool }) => ({ kind: "progress", entryId, previous, leftPool }));
    await db
      .update(imports)
      .set({ effects: sql`${imports.effects} || ${JSON.stringify(effects)}::jsonb` })
      .where(eq(imports.id, importId));
  }
  return result;
}

export type ImportListSpec = { key: string; title: string; description: string | null };
export type ApplyListResult = { added: number; full: number; failed: { key: string; message: string }[] };

/**
 * Puts matched titles on the person's private list for an exported list: the one an import made for it
 * before (same key), else a new one. Titles already there stay where they are; a note the source has wins.
 * A title an import put there before and the person took off since stays off (`lists.imported_items`).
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
    const [list] = await tx
      .select({ id: lists.id, importedItems: lists.importedItems })
      .from(lists)
      .where(and(eq(lists.ownerId, userId), eq(lists.importKey, spec.key)))
      .for("update");
    if (!list) throw new AppError("Liste açılamadı.");
    const imported = new Set(list.importedItems ?? []);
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
        imported.add(item.mediaItemId);
        if (item.note && item.note !== known.note) await tx.update(listItems).set({ note: item.note.slice(0, 500) }).where(eq(listItems.id, known.id));
        continue;
      }
      if (imported.has(item.mediaItemId)) continue; // taken off the list since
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
        imported.add(item.mediaItemId);
        present.set(item.mediaItemId, { id: inserted[0].id, mediaItemId: item.mediaItemId, note: item.note });
        size += 1;
        position += 1;
        result.added += 1;
      }
    }
    await tx.update(lists).set({ updatedAt: new Date(), importedItems: [...imported] }).where(eq(lists.id, list.id));
    await tx.update(imports).set({ listItems: sql`${imports.listItems} + ${result.added}` }).where(eq(imports.id, importId));
  });
  return result;
}

/** `listItems`: items the run had taken off lists that are back on them; `finishes`: shared finishes taken back. */
export type UndoResult = { deleted: number; restored: number; lists: number; listItems: number; finishes: number };

/**
 * "Geri al": the rows the import wrote go, the rows it changed get their old values back (unless a later
 * import changed them since), and the lists it made are deleted. Items it added to a list an earlier
 * import made stay. Its links go back as they were (those it made go), so a later export brings the same
 * watches again; links to rows deleted here go too (they are no rows the person deleted). Items its new
 * rows took off lists go back on them, and the shared list items they finished go back as they were.
 * A run a connection wrote (`automatic`) keeps the links it made: the next sync doesn't bring what was undone.
 */
export async function undoImport(userId: string, importId: string): Promise<UndoResult> {
  if (!isUuid(importId)) throw notFound();
  const [run] = await db.select().from(imports).where(eq(imports.id, importId));
  if (!run || run.userId !== userId) throw notFound();
  if (run.status === "undone") throw new AppError("Bu aktarım zaten geri alındı.");
  const undone = await db.transaction(async (tx) => {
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
    for (const change of [...run.linkChanges].reverse()) {
      const own = and(eq(importLinks.userId, userId), eq(importLinks.key, change.key), eq(importLinks.importId, importId));
      if (change.before) await tx.update(importLinks).set({ ...change.before, updatedAt: new Date() }).where(own);
      else if (!run.automatic) await tx.delete(importLinks).where(own);
    }
    const deleted = await tx
      .delete(diaryEntries)
      .where(and(eq(diaryEntries.userId, userId), eq(diaryEntries.importId, importId), changed.length > 0 ? notInArray(diaryEntries.id, changed) : undefined))
      .returning({ id: diaryEntries.id });
    if (deleted.length > 0 && !run.automatic) {
      await tx.delete(importLinks).where(and(eq(importLinks.userId, userId), inArray(importLinks.entryId, deleted.map((row) => row.id))));
    }
    const removedLists = await tx
      .delete(lists)
      .where(and(eq(lists.ownerId, userId), eq(lists.importId, importId)))
      .returning({ id: lists.id });
    await tx.update(imports).set({ status: "undone", finishedAt: run.finishedAt ?? new Date() }).where(eq(imports.id, importId));
    return { deleted: deleted.length, restored, lists: removedLists.length };
  });
  const items = run.effects.flatMap((effect) => (effect.kind === "list_item" ? [{ ...effect.item, addedAt: new Date(effect.item.addedAt) }] : []));
  const progress = run.effects.flatMap((effect) => (effect.kind === "progress" ? [effect] : []));
  await undoSharedFinishes(userId, progress);
  return { ...undone, listItems: await restoreListItems(userId, items), finishes: progress.length };
}
