// A Trakt export (trakt.tv → Settings → Data): a ZIP of JSON files. What we read:
//   watched-history-<n>.json   every play: a film, or an episode of a series, with the time it was marked
//   watched-movies.json        films marked watched (their plays are in the history)
//   ratings-movies.json, ratings-seasons.json, ratings-shows.json   the person's ratings, 1–10
// Everything else (user-profile, user-settings, network-*, notes-*, comments-*, lists-*…) is never read.
// Films are named by TMDB's id, which the export carries. A series goes to the diary season by season,
// once every episode of the season is watched (TMDB says how many there are: see seasonWatches).
import { filmKey, type ImportFile, type ImportTitle, type SeasonPlays, type SourceWatch } from "./domain";

/** The files a Trakt export is read from; the browser unzips only these. */
export function isTraktFile(path: string): boolean {
  const name = path.toLowerCase().split("/").filter(Boolean).at(-1) ?? "";
  return /^watched-history-\d+\.json$/.test(name) || ["watched-movies.json", "ratings-movies.json", "ratings-seasons.json", "ratings-shows.json"].includes(name);
}

export function looksLikeTrakt(files: ReadonlyMap<string, string>): boolean {
  return [...files.keys()].some((path) => /(^|\/)watched-history-\d+\.json$/i.test(path));
}

type Ids = { trakt?: number; tmdb?: number | null };
type Movie = { title?: string; year?: number | null; ids?: Ids };
type Show = { title?: string; year?: number | null; ids?: Ids };
type HistoryItem = {
  id: number;
  watched_at: string;
  type: "movie" | "episode";
  movie?: Movie;
  show?: Show;
  episode?: { season: number; number: number };
};
type Rating = { rating: number; type: string; movie?: Movie; show?: Show; season?: { number: number } };

/** The day an instant falls on where the person is (the browser's time zone unless one is given). */
export function dayIn(at: string, timeZone?: string): string | null {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** The minute an instant was marked in ("2014-07-17T21:05"), the same in every time zone that matters. */
export const minuteOf = (at: string) => at.slice(0, 16);

/** A catch-up minute: at least this many different films or seasons were marked in it. */
export const CATCH_UP_ITEMS = 3;

const validRating = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10 ? value : null);

function parse<T>(text: string | undefined): T[] {
  if (!text) return [];
  try {
    const data: unknown = JSON.parse(text);
    return Array.isArray(data) ? (data as T[]) : [];
  } catch {
    return [];
  }
}

const tmdbOf = (ids: Ids | undefined) => (typeof ids?.tmdb === "number" && ids.tmdb > 0 ? ids.tmdb : null);
const movieKey = (movie: Movie) => {
  const tmdb = tmdbOf(movie.ids);
  return tmdb ? `movie:${tmdb}` : filmKey(movie.title ?? "", movie.year ?? null);
};
const seasonKey = (show: Show, season: number) => `season:${tmdbOf(show.ids) ?? `trakt${show.ids?.trakt ?? 0}`}:${season}`;

/**
 * A Trakt export as titles (films with their plays) and seasons (their episode plays). Each film watch
 * keeps the time it was marked (`at`), and `catchUp` names the minutes many things were marked at once:
 * those days are when the person caught up on Trakt, not when they watched (see isCatchUp).
 */
export function readTrakt(files: ReadonlyMap<string, string>, timeZone?: string): ImportFile & { catchUp: string[] } {
  const byName = new Map([...files].map(([path, text]) => [path.toLowerCase().split("/").filter(Boolean).at(-1) ?? "", text]));
  const history = [...byName].filter(([name]) => /^watched-history-\d+\.json$/.test(name)).flatMap(([, text]) => parse<HistoryItem>(text));
  const ratings = [...byName].filter(([name]) => name.startsWith("ratings-")).flatMap(([, text]) => parse<Rating>(text));

  const titles = new Map<string, ImportTitle>();
  const titleOf = (movie: Movie) => {
    const key = movieKey(movie);
    let title = titles.get(key);
    if (!title) {
      title = { key, mediaType: "movie", title: movie.title?.trim() || "İsimsiz", year: movie.year ?? null, creators: [], isbns: [], watches: [], tmdb: tmdbOf(movie.ids) };
      titles.set(key, title);
    }
    return title;
  };
  const seasons = new Map<string, SeasonPlays>();
  const marked = new Map<string, Set<string>>();
  const mark = (at: string, item: string) => {
    const minute = minuteOf(at);
    marked.set(minute, (marked.get(minute) ?? new Set()).add(item));
  };

  for (const item of [...history].sort((a, b) => a.watched_at.localeCompare(b.watched_at))) {
    if (typeof item.watched_at !== "string") continue;
    if (item.type === "movie" && item.movie) {
      const title = titleOf(item.movie);
      const day = dayIn(item.watched_at, timeZone);
      if (!day) continue;
      title.watches.push({ key: `trakt:history:${item.id}`, day, rating: null, rewatch: false, note: null, at: item.watched_at });
      mark(item.watched_at, title.key);
    } else if (item.type === "episode" && item.show && item.episode && item.episode.season > 0) {
      const key = seasonKey(item.show, item.episode.season);
      let season = seasons.get(key);
      if (!season) {
        season = {
          key,
          show: { title: item.show.title?.trim() || "İsimsiz", year: item.show.year ?? null, tmdb: tmdbOf(item.show.ids) },
          season: item.episode.season,
          plays: [],
          rating: null,
          showRating: null,
        };
        seasons.set(key, season);
      }
      season.plays.push({ episode: item.episode.number, at: item.watched_at });
      mark(item.watched_at, key);
    }
  }
  for (const movie of parse<{ movie?: Movie }>(byName.get("watched-movies.json")).flatMap((entry) => (entry.movie ? [entry.movie] : []))) titleOf(movie);

  for (const rating of ratings) {
    const value = validRating(rating.rating);
    if (value === null) continue;
    if (rating.type === "movie" && rating.movie) {
      const title = titleOf(rating.movie);
      const latest = title.watches.at(-1);
      if (latest) latest.rating = value;
      else title.watches.push({ key: `trakt:watched:${title.key}`, day: null, rating: value, rewatch: false, note: null });
    } else if (rating.show) {
      for (const season of seasons.values()) {
        if (season.show.tmdb === null || season.show.tmdb !== tmdbOf(rating.show.ids)) continue;
        if (rating.type === "season" && rating.season?.number === season.season) season.rating = value;
        if (rating.type === "show") season.showRating = value;
      }
    }
  }
  // A film marked watched with no play in the history: watched, day unknown.
  for (const title of titles.values()) {
    if (title.watches.length === 0) title.watches.push({ key: `trakt:watched:${title.key}`, day: null, rating: null, rewatch: false, note: null });
  }

  const catchUp = [...marked].filter(([, items]) => items.size >= CATCH_UP_ITEMS).map(([minute]) => minute);
  return { source: "trakt", titles: [...titles.values()], lists: [], seasons: [...seasons.values()], catchUp };
}

/** Whether a watch was marked in a catch-up minute (its day is when the person caught up, not when they watched). */
export const isCatchUp = (watch: Pick<SourceWatch, "at">, catchUp: ReadonlySet<string>) => watch.at !== undefined && catchUp.has(minuteOf(watch.at));

/**
 * A season's watches, given how many episodes it has: the k-th time through is finished once that many
 * episodes have been played k times, on the day the last of those plays was marked. Later times are
 * rewatches; the season's rating goes to the latest. Fewer episodes played than it has: not finished
 * (`partial`), nothing for the diary.
 */
export function seasonWatches(season: SeasonPlays, episodes: number, timeZone?: string): { partial: boolean; watches: SourceWatch[] } {
  const byEpisode = new Map<number, string[]>();
  for (const play of season.plays) byEpisode.set(play.episode, [...(byEpisode.get(play.episode) ?? []), play.at]);
  for (const times of byEpisode.values()) times.sort();
  if (episodes < 1 || byEpisode.size < episodes) return { partial: true, watches: [] };
  const watches: SourceWatch[] = [];
  for (let pass = 1; ; pass++) {
    const times = [...byEpisode.values()].flatMap((plays) => (plays.length >= pass ? [plays[pass - 1]] : []));
    if (times.length < episodes) break;
    const at = times.sort().at(-1)!;
    watches.push({ key: `trakt:${season.key}#${pass}`, day: dayIn(at, timeZone), rating: null, rewatch: pass > 1, note: null, at });
  }
  const latest = watches.at(-1)!;
  latest.rating = season.rating;
  return { partial: false, watches };
}

/** A season as a title to find in the catalog (its watches come once TMDB says how many episodes it has). */
export const seasonTitle = (season: SeasonPlays): ImportTitle => ({
  key: season.key,
  mediaType: "tv",
  title: season.show.title,
  year: season.show.year,
  creators: [],
  isbns: [],
  watches: [],
  tmdb: season.show.tmdb,
  season: season.season,
});

/** The list half-watched seasons can go to, if the person wants them kept somewhere. */
export const PARTIAL_LIST = { key: "trakt:partial-seasons", title: "Yarım kalan sezonlar (Trakt)", description: "Trakt'ta bütün bölümlerini izlemediğin sezonlar." };

/** A watch marked in a catch-up minute: the page lists them, and each goes undated unless the person picks its day. */
export type CatchUpWatch = { key: string; titleKey: string; name: string; day: string | null };

export type TraktPlan = {
  /** Films and finished seasons, with their watches. */
  titles: ImportTitle[];
  /** Seasons found but not finished. */
  partial: ImportTitle[];
  /** Seasons TMDB doesn't know. */
  unknown: number;
  catchUp: CatchUpWatch[];
};

/**
 * What a Trakt file brings once its seasons' episode counts are known (`episodesOf`, undefined while a
 * season isn't found): films and finished seasons as titles, with each watch marked in a catch-up minute
 * undated unless its key is in `useDay`. A series' rating goes to its last finished season, unless that
 * season has its own.
 */
export function traktTitles(
  file: ImportFile & { catchUp?: string[] },
  episodesOf: (seasonKey: string) => number | null | undefined,
  options: { movies: boolean; series: boolean; useDay: ReadonlySet<string>; timeZone?: string },
): TraktPlan {
  const catchUp = new Set(file.catchUp ?? []);
  const marked: CatchUpWatch[] = [];
  const settle = (title: ImportTitle, name: string): ImportTitle => ({
    ...title,
    watches: title.watches.map((watch) => {
      if (!isCatchUp(watch, catchUp)) return watch;
      marked.push({ key: watch.key, titleKey: title.key, name, day: watch.day });
      return options.useDay.has(watch.key) ? watch : { ...watch, day: null };
    }),
  });
  const titles: ImportTitle[] = options.movies ? file.titles.map((title) => settle(title, title.year ? `${title.title} (${title.year})` : title.title)) : [];
  const partial: ImportTitle[] = [];
  let unknown = 0;
  if (options.series) {
    const finished = new Map<number | string, { season: SeasonPlays; title: ImportTitle }>();
    for (const season of file.seasons ?? []) {
      const episodes = episodesOf(season.key);
      if (episodes === undefined) {
        unknown += 1;
        continue;
      }
      const { partial: half, watches } = seasonWatches(season, episodes ?? 0, options.timeZone);
      const title = seasonTitle(season);
      if (half) {
        partial.push(title);
        continue;
      }
      const settled = settle({ ...title, watches }, `${season.show.title} · ${season.season}. Sezon`);
      titles.push(settled);
      const show = season.show.tmdb ?? season.key;
      const last = finished.get(show);
      if (!last || last.season.season < season.season) finished.set(show, { season, title: settled });
    }
    for (const { season, title } of finished.values()) {
      const latest = title.watches.at(-1);
      if (latest && latest.rating === null && season.showRating !== null) latest.rating = season.showRating;
    }
  }
  return { titles, partial, unknown, catchUp: marked };
}
