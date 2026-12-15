// Trakt through its API, as pure rules. What the API gives is what the export file holds (history items,
// ratings), so the export's reading (src/modules/imports/trakt.ts) makes the titles: films play by play,
// series season by season once every episode is watched. A connection takes only the watches made since it
// was connected: a film played since, a season finished since (read from the series' whole history).
import type { ImportFile, ImportTitle } from "@/modules/imports/domain";
import { readTrakt, type TraktPlan } from "@/modules/imports/trakt";

export type TraktMedia = "movie" | "tv";

export const TRAKT_MEDIA: readonly { value: TraktMedia; label: string }[] = [
  { value: "movie", label: "Filmler" },
  { value: "tv", label: "Diziler" },
];

/** The media a connection brings, as a form or the address names them; none → null. */
export function readMedia(values: readonly string[]): TraktMedia[] | null {
  const media = TRAKT_MEDIA.map((option) => option.value).filter((value) => values.includes(value));
  return media.length > 0 ? media : null;
}

/** The tokens Trakt gives (kept sealed): `expiresAt` in milliseconds. */
export type TraktTokens = { access: string; refresh: string; expiresAt: number };

/** Tokens are renewed when they have less than an hour left (or ran out: the refresh token lasts longer). */
export const needsRefresh = (tokens: TraktTokens, now = Date.now()) => tokens.expiresAt - now < 60 * 60 * 1000;

type Ids = { trakt?: number; tmdb?: number | null };
export type TraktHistoryItem = { id: number; watched_at: string; type: string; movie?: { title?: string; year?: number | null; ids?: Ids }; show?: { title?: string; year?: number | null; ids?: Ids }; episode?: { season: number; number: number } };
export type TraktRating = { rating: number; type: string; movie?: { ids?: Ids }; show?: { ids?: Ids }; season?: { number: number } };

/** The series (by Trakt's id) a history has episodes of: their whole history is read for their seasons. */
export function showsOf(history: readonly TraktHistoryItem[]): number[] {
  return [...new Set(history.flatMap((item) => (item.type === "episode" && typeof item.show?.ids?.trakt === "number" ? [item.show.ids.trakt] : [])))];
}

/** The ratings of the films and series in this history (Trakt gives every rating the person has). */
export function relevantRatings(ratings: readonly TraktRating[], history: readonly TraktHistoryItem[]): TraktRating[] {
  const tmdb = (type: string) => new Set(history.flatMap((item) => (item.type === type ? [(type === "movie" ? item.movie : item.show)?.ids?.tmdb ?? null] : [])).filter((id): id is number => typeof id === "number"));
  const movies = tmdb("movie");
  const shows = tmdb("episode");
  return ratings.filter((rating) => {
    if (rating.type === "movie") return movies.has(rating.movie?.ids?.tmdb ?? -1);
    if (rating.type === "season" || rating.type === "show") return shows.has(rating.show?.ids?.tmdb ?? -1);
    return false;
  });
}

/**
 * What the API gave, read as the export is (days in `timeZone`). Unlike an export's, a play marked in the
 * same minute as others keeps its day: it was marked since connecting, when the person watched it (a whole
 * season marked at once included), so it counts as "İzledim" that day.
 */
export function traktFile(history: readonly TraktHistoryItem[], ratings: readonly TraktRating[], timeZone: string): ImportFile & { catchUp: string[] } {
  const file = readTrakt(
    new Map([
      ["watched-history-1.json", JSON.stringify(history)],
      ["ratings-all.json", JSON.stringify(ratings)],
    ]),
    timeZone,
  );
  return { ...file, catchUp: [] };
}

/** The watches made since the connection (`at`: when Trakt has them marked), without that time. */
export function sinceConnection(plan: TraktPlan, since: Date): ImportTitle[] {
  return plan.titles.flatMap((title) => {
    const watches = title.watches.filter((watch) => watch.at !== undefined && new Date(watch.at) >= since).map((watch) => ({ ...watch, at: undefined }));
    return watches.length > 0 ? [{ ...title, watches }] : [];
  });
}

/** What Trakt says changed last (`/sync/last_activities`): a sync with the same marks has nothing new to read. */
export function activityMarks(activities: unknown, media: readonly TraktMedia[]): Record<string, string> {
  const at = (group: string, field: string) => {
    const value = (activities as Record<string, Record<string, unknown> | undefined> | null)?.[group]?.[field];
    return typeof value === "string" ? value : "";
  };
  const marks: Record<string, string> = {};
  if (media.includes("movie")) marks.movies = `${at("movies", "watched_at")}|${at("movies", "rated_at")}`;
  if (media.includes("tv")) marks.series = `${at("episodes", "watched_at")}|${at("seasons", "rated_at")}|${at("shows", "rated_at")}`;
  return marks;
}

export const sameMarks = (a: Record<string, string>, b: Record<string, string>) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return keys.size > 0 && [...keys].every((key) => a[key] === b[key]);
};
