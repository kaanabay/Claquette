import "server-only";
import { and, asc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { connections, importLinks, imports, type ImportSeen } from "@/db/schema";
import { AppError } from "@/lib/action-state";
import type { ImportFile, ImportTitle } from "@/modules/imports/domain";
import { matchTitles } from "@/modules/imports/match";
import { applyTitles, finishImport, previewTitles, type ImportPreview } from "@/modules/imports/service";
import { seasonTitle, traktTitles } from "@/modules/imports/trakt";
import { changedOnly, holdBack, mergeTitles, SYNC_EVERY_MS, watchedKey, withWatchedRows, type Provider } from "./domain";
import { ConnectionError, fetchLetterboxdFeed } from "./feed";
import { feedTitles, readLetterboxdFeed, readUsername } from "./letterboxd";
import { seal, unseal } from "./secret";
import {
  activityMarks,
  needsRefresh,
  readMedia,
  relevantRatings,
  sameMarks,
  showsOf,
  sinceConnection,
  traktFile,
  type TraktHistoryItem,
  type TraktMedia,
  type TraktRating,
  type TraktTokens,
} from "./trakt";
import { EXPIRED, exchangeTraktCode, refreshTraktTokens, revokeTrakt, traktConfigured, traktGet, traktPages, traktUsername } from "./trakt-api";

// Bringing what a person logs on another site, from the moment they connect it on. A sync reads what the
// site has since then (and what an earlier sync held back), leaves out what was brought already (links), and
// writes the rest as an import run of its own (`imports.automatic`): the import's merge, its "Geri al", and
// what every watch sets off (lists that let go of it, shared lists that count it). On its own (opening the
// app, the daily run) a sync holds back titles Claquette has other values for and the page asks about them;
// "Şimdi eşitle" asks first. One sync at a time per connection (`checkedAt` is claimed). Letterboxd is read
// from its public feed (letterboxd.ts), Trakt from its API with the person's permission (trakt.ts).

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

/** Days of Trakt's plays are read in Turkey's time, as everywhere in Claquette. */
const TIME_ZONE = "Europe/Istanbul";

/**
 * What the site has that wasn't brought yet: logged since the connection, and what a sync held back.
 * `cursor`: the site's state to keep once it is written (Trakt), so the next sync reads only on a change.
 */
async function collect(connection: Connection): Promise<{ titles: ImportTitle[]; cursor?: Record<string, string> }> {
  if (connection.provider === "trakt") return collectTrakt(connection);
  const fresh = feedTitles(readLetterboxdFeed(await fetchLetterboxdFeed(connection.handle)), connection.since);
  const titles = mergeTitles(connection.pending, fresh);
  const keys = titles.flatMap((title) => [...title.watches.map((watch) => watch.key), watchedKey(title.key)]);
  const links = await linkSeen(connection.userId, keys);
  return { titles: withWatchedRows(changedOnly(titles, links), links) };
}

/** The connection's Trakt tokens, renewed (and kept) when they are about to run out. */
async function traktTokens(connection: Connection): Promise<TraktTokens> {
  if (!traktConfigured()) throw new ConnectionError("Trakt bağlantısı bu sunucuda kapalı.");
  const opened = connection.secret ? unseal(connection.secret) : null;
  if (!opened) throw new ConnectionError(EXPIRED);
  let tokens = JSON.parse(opened) as TraktTokens;
  if (needsRefresh(tokens)) {
    tokens = await refreshTraktTokens(tokens);
    await db.update(connections).set({ secret: seal(JSON.stringify(tokens)) }).where(own(connection.userId, "trakt"));
  }
  return tokens;
}

/** How many episodes each season of the file has (TMDB, through the import's matching): undefined when unknown. */
async function episodeCounts(userId: string, file: ImportFile): Promise<(key: string) => number | null | undefined> {
  const seasons = (file.seasons ?? []).map(seasonTitle);
  if (seasons.length === 0) return () => undefined;
  const results = new Map((await matchTitles(userId, "trakt", seasons.map(requestOf))).map((result) => [result.key, result]));
  return (key) => {
    const result = results.get(key);
    return result?.status === "matched" ? (result.choice?.episodes ?? null) : undefined;
  };
}

/**
 * Trakt: nothing is read when its last activities are as the last sync left them. Otherwise the plays since
 * the connection (films, and the episodes it chose), the whole history of each series with an episode played
 * since (a season counts once every episode is played), and the ratings of those, read as the export is.
 */
async function collectTrakt(connection: Connection): Promise<{ titles: ImportTitle[]; cursor: Record<string, string> }> {
  const tokens = await traktTokens(connection);
  const media = readMedia(connection.mediaTypes) ?? ["movie", "tv"];
  const marks = activityMarks(await traktGet("/sync/last_activities", tokens), media);
  let fresh: ImportTitle[] = [];
  if (!sameMarks(marks, connection.cursor)) {
    const start = encodeURIComponent(connection.since.toISOString());
    const movies = media.includes("movie") ? await traktPages<TraktHistoryItem>(`/sync/history/movies?start_at=${start}`, tokens) : [];
    const episodes = media.includes("tv") ? await traktPages<TraktHistoryItem>(`/sync/history/episodes?start_at=${start}`, tokens) : [];
    const shows: TraktHistoryItem[] = [];
    for (const id of showsOf(episodes).slice(0, 50)) shows.push(...(await traktPages<TraktHistoryItem>(`/sync/history/shows/${id}`, tokens)));
    const ratings: TraktRating[] = [
      ...(movies.length > 0 ? await traktGet<TraktRating[]>("/sync/ratings/movies", tokens) : []),
      ...(shows.length > 0 ? await traktGet<TraktRating[]>("/sync/ratings/seasons", tokens) : []),
      ...(shows.length > 0 ? await traktGet<TraktRating[]>("/sync/ratings/shows", tokens) : []),
    ];
    const history = [...movies, ...shows];
    const file = traktFile(history, relevantRatings(ratings, history), TIME_ZONE);
    const plan = traktTitles(file, await episodeCounts(connection.userId, file), { movies: media.includes("movie"), series: media.includes("tv"), useDay: new Set(), timeZone: TIME_ZONE });
    fresh = sinceConnection(plan, connection.since);
  }
  const titles = mergeTitles(connection.pending, fresh);
  const links = await linkSeen(connection.userId, titles.flatMap((title) => title.watches.map((watch) => watch.key)));
  return { titles: changedOnly(titles, links), cursor: marks };
}

const requestOf = (title: ImportTitle) => ({
  key: title.key,
  mediaType: title.mediaType,
  title: title.title,
  year: title.year,
  creators: title.creators,
  isbns: title.isbns,
  tmdb: title.tmdb,
  season: title.season,
});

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
  let cursor: Record<string, string> | undefined;
  try {
    ({ titles, cursor } = await collect(connection));
  } catch (error) {
    if (!(error instanceof ConnectionError)) throw error;
    await db.update(connections).set({ error: error.message }).where(own(connection.userId, provider));
    if (mode === "auto") return { provider, added: 0, updated: 0, finished: 0, pending: 0 };
    throw new AppError(error.message);
  }
  await matchTitles(connection.userId, provider, titles.map(requestOf));
  const preview = titles.length > 0 ? await previewTitles(connection.userId, provider, titles) : null;
  const conflicts = new Set(preview?.conflicts.map((conflict) => conflict.key) ?? []);
  if (mode === "ask" && conflicts.size > 0) return { provider, conflicts: preview!.conflicts };
  const { now, held } = mode === "auto" ? holdBack(titles, conflicts) : { now: typeof mode === "object" ? keeping(titles, mode.keep) : titles, held: [] };
  const written = await write(connection, now);
  await db
    .update(connections)
    .set({
      pending: held.map((title) => ({ ...title, watches: title.watches.filter((watch) => watch.key !== watchedKey(title.key)) })),
      ...(cursor ? { cursor } : {}),
      syncedAt: new Date(),
      error: null,
    })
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

/**
 * Connects the person's Trakt with the code its page sent back (and the PKCE verifier of that sign-in): the
 * tokens are kept sealed, `media` says what comes (films, series). What they watch from now on comes; nothing
 * watched before. "already": a connection was there; it keeps its day and choices and takes the new permission.
 */
export async function connectTrakt(userId: string, code: string, verifier: string, media: TraktMedia[]): Promise<"connected" | "already"> {
  if (!traktConfigured()) throw new ConnectionError("Trakt bağlantısı bu sunucuda açık değil.");
  const tokens = await exchangeTraktCode(code, verifier);
  const handle = await traktUsername(tokens);
  const now = new Date();
  const inserted = await db
    .insert(connections)
    .values({ userId, provider: "trakt", handle, mediaTypes: media, since: now, checkedAt: now, syncedAt: now, secret: seal(JSON.stringify(tokens)) })
    .onConflictDoNothing()
    .returning({ handle: connections.handle });
  if (inserted.length > 0) return "connected";
  await db.update(connections).set({ handle, secret: seal(JSON.stringify(tokens)), error: null }).where(own(userId, "trakt"));
  return "already";
}

/** What a Trakt connection brings from now on (films, series); the next sync reads again. */
export async function setConnectionMedia(userId: string, provider: Provider, media: TraktMedia[]): Promise<void> {
  const rows = await db.update(connections).set({ mediaTypes: media, cursor: {} }).where(own(userId, provider)).returning({ provider: connections.provider });
  if (rows.length === 0) throw new AppError("Bağlantı bulunamadı.");
}

/** "Gelenleri yalnız ben göreyim": the rows a connection writes from now on. */
export async function setConnectionPrivacy(userId: string, provider: Provider, isPrivate: boolean): Promise<void> {
  const rows = await db.update(connections).set({ isPrivate }).where(own(userId, provider)).returning({ provider: connections.provider });
  if (rows.length === 0) throw new AppError("Bağlantı bulunamadı.");
}

/** Ends the connection (Trakt's permission is taken back too). What it brought stays in the diary. */
export async function disconnect(userId: string, provider: Provider): Promise<void> {
  const rows = await db.delete(connections).where(own(userId, provider)).returning({ secret: connections.secret });
  if (rows.length === 0) throw new AppError("Bağlantı bulunamadı.");
  const opened = rows[0].secret && traktConfigured() ? unseal(rows[0].secret) : null;
  if (opened) await revokeTrakt(JSON.parse(opened) as TraktTokens);
}
