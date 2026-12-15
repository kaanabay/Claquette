import "server-only";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { importMatches, mediaItems, type ImportCandidate } from "@/db/schema";
import { titleColumns } from "@/modules/media/columns";
import { googleBooksFind } from "@/modules/media/providers/google-books";
import { titleFold } from "@/modules/media/providers/matching";
import { openLibraryByIsbn, openLibraryFind } from "@/modules/media/providers/open-library";
import { tmdbFindMovies, tmdbProvider } from "@/modules/media/providers/tmdb";
import type { FoundTitle, SeasonOption } from "@/modules/media/providers/types";
import { allTitles } from "@/modules/media/titles";
import type { ImportSource } from "./domain";
import { pickBook, pickFilm, type Picked } from "./pick";

// Finding each title of an export in the catalog, asking the sources as little as possible:
// - what a title turned out to be is kept per person (import_matches), so the same file uploaded
//   again asks nothing; a match never changes, only "not found" is asked again, a day later (and a
//   season's episode count, which grows while it is on air);
// - a title the catalog already holds (anyone added it) is taken from there;
// - films: by TMDB id when the export has it (Trakt), else TMDB by name and year; seasons: the series'
//   seasons from TMDB, once per series; books: by ISBN (Google Books, then Open Library), then by name
//   and author. Open Library is asked at most once a second, as it asks of unnamed clients.

export type MatchRequest = {
  key: string;
  mediaType: "movie" | "book" | "tv";
  title: string;
  year: number | null;
  creators: string[];
  isbns: string[];
  /** TMDB's id of the film, or of a season's series. */
  tmdb?: number | null;
  season?: number | null;
};

export type MatchStatus = "matched" | "uncertain" | "missing" | "skipped";

export type MatchResult = { key: string; status: MatchStatus; choice: ImportCandidate | null; candidates: ImportCandidate[] };

/** "Not found" is asked again after this long (a source may have added the title meanwhile). */
const RETRY_MISSING_MS = 24 * 60 * 60 * 1000;

const PROVIDER_OF: Record<"movie" | "book" | "tv", readonly string[]> = { movie: ["tmdb"], book: ["google_books", "open_library"], tv: ["tmdb"] };

const candidate = (provider: string, mediaType: string, found: FoundTitle): ImportCandidate => ({ provider, mediaType, ...found });

function fromPicked(key: string, provider: string, mediaType: string, picked: Picked): Omit<MatchResult, "key"> & { key: string } {
  return {
    key,
    status: picked.status,
    choice: picked.choice ? candidate(provider, mediaType, picked.choice) : null,
    candidates: picked.candidates.map((found) => candidate(provider, mediaType, found)),
  };
}

let openLibraryNext = 0;
/** Waits for Open Library's turn: a request a second from this server instance. */
async function openLibraryTurn() {
  const now = Date.now();
  const at = Math.max(now, openLibraryNext);
  openLibraryNext = at + 1000;
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
}

/** A catalog item from a source as a candidate. */
type CatalogRow = Awaited<ReturnType<typeof catalogRows>>[number];
const fromCatalog = (row: CatalogRow): ImportCandidate => ({
  provider: row.source,
  externalId: row.externalId!,
  mediaType: row.mediaType,
  title: row.title,
  originalTitle: row.originalTitle,
  year: row.year,
  creators: row.creators,
  imageUrl: row.imageUrl,
});

function catalogRows(where: ReturnType<typeof and>) {
  return db
    .select({ source: mediaItems.source, externalId: mediaItems.externalId, mediaType: mediaItems.mediaType, ...titleColumns, year: mediaItems.year, creators: mediaItems.creators, imageUrl: mediaItems.imageUrl })
    .from(mediaItems)
    .where(where)
    .limit(10);
}

/** Catalog items of a type from these sources named so (any of their names), in Postgres' lower case first. */
async function catalogByName(mediaType: "movie" | "book", title: string) {
  const lower = title.toLowerCase();
  const rows = await catalogRows(
    and(
      eq(mediaItems.mediaType, mediaType),
      inArray(mediaItems.source, [...PROVIDER_OF[mediaType]]),
      sql`${mediaItems.externalId} is not null`,
      or(sql`lower(${mediaItems.title}) = ${lower}`, sql`lower(${mediaItems.originalTitle}) = ${lower}`, sql`lower(${mediaItems.internationalTitle}) = ${lower}`),
    ),
  );
  const folded = titleFold(title);
  return rows.filter((row) => allTitles(row).some((name) => titleFold(name) === folded));
}

async function findFilm(request: MatchRequest): Promise<MatchResult> {
  if (request.tmdb) {
    // Named by its TMDB id: nothing to search (the catalog's names, when someone added it already).
    const externalId = `movie:${request.tmdb}`;
    const [known] = await catalogRows(and(eq(mediaItems.source, "tmdb"), eq(mediaItems.externalId, externalId)));
    const choice: ImportCandidate = known
      ? fromCatalog(known)
      : { provider: "tmdb", externalId, mediaType: "movie", title: request.title, originalTitle: null, year: request.year, creators: [], imageUrl: null };
    return { key: request.key, status: "matched", choice, candidates: [] };
  }
  if (request.year !== null) {
    const known = (await catalogByName("movie", request.title)).filter((row) => row.year === request.year);
    if (known.length === 1) return { key: request.key, status: "matched", choice: fromCatalog(known[0]), candidates: [] };
  }
  const inYear = await tmdbFindMovies(request.title, request.year);
  if (inYear.length > 0 || request.year === null) return fromPicked(request.key, "tmdb", "movie", pickFilm(inYear, request.title, request.year));
  // Nothing that year: the site's year may be another release's.
  return fromPicked(request.key, "tmdb", "movie", pickFilm(await tmdbFindMovies(request.title, null), request.title, request.year));
}

async function findBook(request: MatchRequest): Promise<MatchResult> {
  const matched = (choice: ImportCandidate): MatchResult => ({ key: request.key, status: "matched", choice, candidates: [] });
  if (request.isbns.length > 0) {
    const [known] = await catalogRows(and(eq(mediaItems.mediaType, "book"), inArray(sql<string>`${mediaItems.metadata}->>'isbn'`, request.isbns), sql`${mediaItems.externalId} is not null`));
    if (known) return matched(fromCatalog(known));
  }
  const author = request.creators[0] ?? null;
  const byName = (await catalogByName("book", request.title)).filter((row) => pickBook([{ ...fromCatalog(row) }], request.title, request.creators).status === "matched");
  if (byName.length > 0) return matched(fromCatalog(byName[0]));

  for (const isbn of request.isbns.slice(0, 2)) {
    try {
      const [volume] = await googleBooksFind(`isbn:${isbn}`);
      if (volume) return matched(candidate("google_books", "book", volume));
    } catch (error) {
      console.warn("[imports] google books isbn failed:", error);
    }
    await openLibraryTurn();
    const edition = await openLibraryByIsbn(isbn, request.creators).catch(() => null);
    if (edition) return matched(candidate("open_library", "book", edition));
  }

  const query = `intitle:"${request.title.replace(/"/g, "")}"${author ? ` inauthor:"${author.replace(/"/g, "")}"` : ""}`;
  const google = await googleBooksFind(query).catch(() => [] as FoundTitle[]);
  const fromGoogle = fromPicked(request.key, "google_books", "book", pickBook(google, request.title, request.creators));
  if (fromGoogle.status === "matched") return fromGoogle;
  await openLibraryTurn();
  const works = await openLibraryFind(request.title, author);
  const fromOpenLibrary = fromPicked(request.key, "open_library", "book", pickBook(works, request.title, request.creators));
  if (fromOpenLibrary.status === "matched") return fromOpenLibrary;
  const candidates = [...fromGoogle.candidates.slice(0, 2), ...fromOpenLibrary.candidates].slice(0, 4);
  return { key: request.key, status: candidates.length > 0 ? "uncertain" : "missing", choice: null, candidates };
}

/** A season of a series by TMDB's ids, with its episode count; each series is asked once per batch. */
async function findSeason(request: MatchRequest, seasonsOf: Map<number, Promise<SeasonOption[]>>): Promise<MatchResult> {
  const missing: MatchResult = { key: request.key, status: "missing", choice: null, candidates: [] };
  if (!request.tmdb || !request.season) return missing;
  let pending = seasonsOf.get(request.tmdb);
  if (!pending) {
    pending = tmdbProvider.getSeasons!(`tv:${request.tmdb}`);
    seasonsOf.set(request.tmdb, pending);
  }
  const option = (await pending).find((season) => season.seasonNumber === request.season);
  if (!option) return missing;
  return {
    key: request.key,
    status: "matched",
    choice: {
      provider: "tmdb",
      externalId: option.externalId,
      mediaType: "tv",
      title: request.title,
      originalTitle: null,
      year: option.year,
      creators: [],
      imageUrl: option.imageUrl,
      seasonNumber: option.seasonNumber,
      episodes: option.episodes,
    },
    candidates: [],
  };
}

/** Runs `work` over `items`, at most `limit` at a time, keeping their order. */
async function mapLimit<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const at = next++;
        results[at] = await work(items[at]);
      }
    }),
  );
  return results;
}

/**
 * What each title is: from the person's earlier imports when known, else found and kept. A source
 * failing (down, out of quota) leaves the title "missing" without keeping it, so the next try asks again.
 */
export async function matchTitles(userId: string, source: ImportSource, requests: readonly MatchRequest[]): Promise<MatchResult[]> {
  if (requests.length === 0) return [];
  const stored = await db
    .select()
    .from(importMatches)
    .where(and(eq(importMatches.userId, userId), eq(importMatches.source, source), inArray(importMatches.sourceKey, requests.map((request) => request.key))));
  const known = new Map(stored.map((row) => [row.sourceKey, row]));
  const books = requests.some((request) => request.mediaType === "book");
  const seasonsOf = new Map<number, Promise<SeasonOption[]>>();
  return mapLimit(requests, books ? 2 : 4, async (request): Promise<MatchResult> => {
    const row = known.get(request.key);
    const fresh = row && Date.now() - row.updatedAt.getTime() < RETRY_MISSING_MS;
    // Kept: a person's pick, a match (a season's only for a day: its episode count may grow), "not found" for a day.
    // Candidates to pick from are asked again when the title now comes with its TMDB id (a connection's feed).
    const settled = row && (row.status === "matched" || row.status === "skipped" || (row.status === "uncertain" && !request.tmdb));
    if (row && (row.byPerson || fresh || (settled && request.mediaType !== "tv"))) {
      return { key: request.key, status: row.status, choice: row.choice, candidates: row.candidates };
    }
    let result: MatchResult;
    try {
      result = request.mediaType === "movie" ? await findFilm(request) : request.mediaType === "tv" ? await findSeason(request, seasonsOf) : await findBook(request);
    } catch (error) {
      console.warn(`[imports] matching ${request.mediaType} failed:`, error);
      return { key: request.key, status: "missing", choice: null, candidates: [] };
    }
    const values = { status: result.status, choice: result.choice, candidates: result.candidates, byPerson: false, updatedAt: new Date() };
    await db
      .insert(importMatches)
      .values({ userId, source, sourceKey: request.key, ...values })
      .onConflictDoUpdate({ target: [importMatches.userId, importMatches.source, importMatches.sourceKey], set: values, setWhere: sql`${importMatches.byPerson} = false` });
    return result;
  });
}

/** The person's own answer for a title: this one (`choice`), or none of them (skipped). */
export async function decideMatch(userId: string, source: ImportSource, key: string, choice: ImportCandidate | null): Promise<MatchResult> {
  const values = { status: choice ? ("matched" as const) : ("skipped" as const), choice, candidates: [], byPerson: true, updatedAt: new Date() };
  await db
    .insert(importMatches)
    .values({ userId, source, sourceKey: key, ...values })
    .onConflictDoUpdate({ target: [importMatches.userId, importMatches.source, importMatches.sourceKey], set: { status: values.status, choice, byPerson: true, updatedAt: values.updatedAt } });
  return { key, status: values.status, choice, candidates: [] };
}

/** The matched titles among `keys`, with what they are. */
export async function matchesFor(userId: string, source: ImportSource, keys: readonly string[]): Promise<Map<string, ImportCandidate>> {
  if (keys.length === 0) return new Map();
  const rows = await db
    .select({ key: importMatches.sourceKey, choice: importMatches.choice })
    .from(importMatches)
    .where(and(eq(importMatches.userId, userId), eq(importMatches.source, source), eq(importMatches.status, "matched"), inArray(importMatches.sourceKey, [...keys])));
  return new Map(rows.flatMap((row) => (row.choice ? [[row.key, row.choice] as const] : [])));
}

export { PROVIDER_OF };
