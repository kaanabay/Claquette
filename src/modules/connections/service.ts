import "server-only";
import { and, asc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { connections, importLinks, imports, type ImportSeen } from "@/db/schema";
import { AppError } from "@/lib/action-state";
import type { ImportTitle } from "@/modules/imports/domain";
import { matchTitles } from "@/modules/imports/match";
import { applyTitles, finishImport, previewTitles, type ImportPreview } from "@/modules/imports/service";
import { changedOnly, holdBack, mergeTitles, SYNC_EVERY_MS, watchedKey, withWatchedRows, type Provider } from "./domain";
import { ConnectionError, fetchLetterboxdFeed } from "./feed";
import { feedTitles, readLetterboxdFeed, readUsername } from "./letterboxd";

// Bringing what a person logs on another site, from the moment they connect it on. A sync reads what the
// site has since then (and what an earlier sync held back), leaves out what was brought already (links), and
// writes the rest as an import run of its own (`imports.automatic`): the import's merge, its "Geri al", and
// what every watch sets off (lists that let go of it, shared lists that count it). On its own (opening the
// app, the daily run) a sync holds back titles Claquette has other values for and the page asks about them;
// "Şimdi eşitle" asks first. One sync at a time per connection (`checkedAt` is claimed).

type Connection = typeof connections.$inferSelect;

/** `pending`: titles this sync held back that weren't waiting already. */
export type SyncResult = { provider: Provider; added: number; updated: number; finished: number; pending: number };
export type SyncQuestion = { provider: Provider; conflicts: ImportPreview["conflicts"] };

const own = (userId: string, provider: Provider) => and(eq(connections.userId, userId), eq(connections.provider, provider));

/** The connection, for one sync, unless another started within `gapMs` (that one is still at it, or just was). */
async function claim(userId: string, provider: Provider, gapMs: number): Promise<Connection | null> {
  const now = new Date();
  const [row] = await db
    .update(connections)
    .set({ checkedAt: now })
    .where(and(own(userId, provider), or(isNull(connections.checkedAt), lt(connections.checkedAt, new Date(now.getTime() - gapMs)))))
    .returning();
  return row ?? null;
}

/** What the import links say each site said last time, by watch key. */
async function linkSeen(userId: string, keys: readonly string[]): Promise<Map<string, ImportSeen | null>> {
  if (keys.length === 0) return new Map();
  const rows = await db
    .select({ key: importLinks.key, seen: importLinks.seen })
    .from(importLinks)
    .where(and(eq(importLinks.userId, userId), inArray(importLinks.key, [...keys])));
  return new Map(rows.map((row) => [row.key, row.seen]));
}

/** What the site has that wasn't brought yet: logged since the connection, and what a sync held back. */
async function collect(connection: Connection): Promise<ImportTitle[]> {
  if (connection.provider !== "letterboxd") throw new ConnectionError("Bu bağlantı henüz eşitlenemiyor.");
  const fresh = feedTitles(readLetterboxdFeed(await fetchLetterboxdFeed(connection.handle)), connection.since);
  const titles = mergeTitles(connection.pending, fresh);
  const keys = titles.flatMap((title) => [...title.watches.map((watch) => watch.key), watchedKey(title.key)]);
  const links = await linkSeen(connection.userId, keys);
  return withWatchedRows(changedOnly(titles, links), links);
}

const keeping = (titles: readonly ImportTitle[], keep: ReadonlySet<string>) =>
  titles.map((title) => ({ ...title, watches: title.watches.map((watch) => ({ ...watch, keep: keep.has(watch.key) })) }));

/** Writes the titles as an automatic run of their own (dropped again when it wrote nothing). */
async function write(connection: Connection, titles: readonly ImportTitle[]) {
  if (titles.length === 0) return { added: 0, updated: 0, finished: 0 };
  const [run] = await db.insert(imports).values({ userId: connection.userId, source: connection.provider, automatic: true }).returning({ id: imports.id });
  try {
    const result = await applyTitles(connection.userId, run.id, titles, connection.isPrivate);
    return { added: result.added, updated: result.updated, finished: result.finished };
  } finally {
    await finishImport(connection.userId, run.id);
  }
}

/**
 * One sync. `auto`: what Claquette has other values for is held back (`pending`). `ask`: when there is
 * such a thing nothing is written and the conflicts come back to be picked. `keep`: everything is written,
 * Claquette's values kept for these watches.
 */
async function sync(connection: Connection, mode: "auto" | "ask" | { keep: ReadonlySet<string> }): Promise<SyncResult | SyncQuestion> {
  const provider = connection.provider;
  let titles: ImportTitle[];
  try {
    titles = await collect(connection);
  } catch (error) {
    if (!(error instanceof ConnectionError)) throw error;
    await db.update(connections).set({ error: error.message }).where(own(connection.userId, provider));
    if (mode === "auto") return { provider, added: 0, updated: 0, finished: 0, pending: 0 };
    throw new AppError(error.message);
  }
  const requests = titles.map((title) => ({ key: title.key, mediaType: title.mediaType, title: title.title, year: title.year, creators: title.creators, isbns: title.isbns, tmdb: title.tmdb, season: title.season }));
  await matchTitles(connection.userId, provider, requests);
  const preview = titles.length > 0 ? await previewTitles(connection.userId, provider, titles) : null;
  const conflicts = new Set(preview?.conflicts.map((conflict) => conflict.key) ?? []);
  if (mode === "ask" && conflicts.size > 0) return { provider, conflicts: preview!.conflicts };
  const { now, held } = mode === "auto" ? holdBack(titles, conflicts) : { now: typeof mode === "object" ? keeping(titles, mode.keep) : titles, held: [] };
  const written = await write(connection, now);
  await db
    .update(connections)
    .set({ pending: held.map((title) => ({ ...title, watches: title.watches.filter((watch) => watch.key !== watchedKey(title.key)) })), syncedAt: new Date(), error: null })
    .where(own(connection.userId, provider));
  const waiting = new Set(connection.pending.map((title) => title.key));
  return { provider, ...written, pending: held.filter((title) => !waiting.has(title.key)).length };
}

/** Opening the app: each of the person's connections not asked in the last 15 minutes, on its own. */
export async function syncDue(userId: string): Promise<SyncResult[]> {
  const rows = await db.select({ provider: connections.provider }).from(connections).where(eq(connections.userId, userId));
  const results: SyncResult[] = [];
  for (const { provider } of rows) {
    const connection = await claim(userId, provider, SYNC_EVERY_MS);
    if (!connection) continue;
    try {
      results.push((await sync(connection, "auto")) as SyncResult);
    } catch (error) {
      console.warn(`[connections] ${provider} sync failed:`, error);
    }
  }
  return results;
}

/** "Şimdi eşitle": asks first when Claquette has other values (`keep` answers: those watches keep Claquette's). */
export async function syncNow(userId: string, provider: Provider, keep?: readonly string[]): Promise<SyncResult | SyncQuestion> {
  const connection = await claim(userId, provider, 2000);
  if (!connection) {
    const [exists] = await db.select({ provider: connections.provider }).from(connections).where(own(userId, provider));
    throw new AppError(exists ? "Az önce eşitlendi; birkaç saniye sonra yeniden dene." : "Bağlantı bulunamadı.");
  }
  return sync(connection, keep ? { keep: new Set(keep) } : "ask");
}

/** The daily run: every connection not asked in the last 15 minutes, the longest waiting first, within `budgetMs`. */
export async function syncAll(budgetMs: number): Promise<{ checked: number; added: number; failed: number }> {
  const started = Date.now();
  const due = await db
    .select({ userId: connections.userId, provider: connections.provider })
    .from(connections)
    .where(or(isNull(connections.checkedAt), lt(connections.checkedAt, new Date(started - SYNC_EVERY_MS))))
    .orderBy(asc(connections.checkedAt))
    .limit(500);
  const outcome = { checked: 0, added: 0, failed: 0 };
  for (const row of due) {
    if (Date.now() - started > budgetMs) break;
    const connection = await claim(row.userId, row.provider, SYNC_EVERY_MS);
    if (!connection) continue;
    outcome.checked += 1;
    try {
      outcome.added += ((await sync(connection, "auto")) as SyncResult).added;
    } catch (error) {
      outcome.failed += 1;
      console.warn(`[connections] daily ${row.provider} sync failed:`, error);
    }
  }
  return outcome;
}

/**
 * Connects the person's Letterboxd: the feed is read once to see the member exists. What they log from now
 * on comes; nothing logged before.
 */
export async function connectLetterboxd(userId: string, value: string): Promise<string> {
  const handle = readUsername(value);
  if (!handle) throw new AppError("Letterboxd kullanıcı adı 2–15 harf, rakam ya da alt çizgidir (ör. letterboxd.com/ad).");
  try {
    readLetterboxdFeed(await fetchLetterboxdFeed(handle));
  } catch (error) {
    if (error instanceof ConnectionError) throw new AppError(error.message);
    throw error;
  }
  const now = new Date();
  const inserted = await db
    .insert(connections)
    .values({ userId, provider: "letterboxd", handle, mediaTypes: ["movie"], since: now, checkedAt: now, syncedAt: now })
    .onConflictDoNothing()
    .returning({ handle: connections.handle });
  if (inserted.length === 0) throw new AppError("Letterboxd zaten bağlı; başka bir hesabı bağlamak için önce bağlantıyı kaldır.");
  return handle;
}

/** "Gelenleri yalnız ben göreyim": the rows a connection writes from now on. */
export async function setConnectionPrivacy(userId: string, provider: Provider, isPrivate: boolean): Promise<void> {
  const rows = await db.update(connections).set({ isPrivate }).where(own(userId, provider)).returning({ provider: connections.provider });
  if (rows.length === 0) throw new AppError("Bağlantı bulunamadı.");
}

/** Ends the connection. What it brought stays in the diary (each sync can still be undone). */
export async function disconnect(userId: string, provider: Provider): Promise<void> {
  const rows = await db.delete(connections).where(own(userId, provider)).returning({ provider: connections.provider });
  if (rows.length === 0) throw new AppError("Bağlantı bulunamadı.");
}
