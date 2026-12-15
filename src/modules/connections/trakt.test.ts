import { describe, expect, it } from "vitest";
import { traktTitles } from "@/modules/imports/trakt";
import { activityMarks, needsRefresh, readMedia, relevantRatings, sameMarks, showsOf, sinceConnection, traktFile, type TraktHistoryItem, type TraktRating } from "./trakt";

const show = { title: "Bağlı Dizi", year: 2024, ids: { trakt: 99, tmdb: 6001 } };
const film = (id: number, tmdb: number, at: string): TraktHistoryItem => ({ id, watched_at: at, type: "movie", movie: { title: `Film ${tmdb}`, year: 2020, ids: { trakt: tmdb, tmdb } } });
const episode = (id: number, season: number, number: number, at: string): TraktHistoryItem => ({ id, watched_at: at, type: "episode", show, episode: { season, number } });

const since = new Date("2026-12-10T12:00:00Z");
const history: TraktHistoryItem[] = [
  film(1, 501, "2026-12-09T20:00:00.000Z"),
  film(2, 502, "2026-12-11T20:00:00.000Z"),
  // Season 1: begun before connecting, finished after.
  episode(10, 1, 1, "2026-12-08T19:00:00.000Z"),
  episode(11, 1, 2, "2026-12-11T10:00:00.000Z"),
  episode(12, 1, 3, "2026-12-12T19:00:00.000Z"),
  // Season 2: finished before connecting.
  episode(20, 2, 1, "2026-12-01T19:00:00.000Z"),
  episode(21, 2, 2, "2026-12-02T19:00:00.000Z"),
  // Season 3: marked all at once after connecting (an export would take this minute for a catch-up).
  episode(30, 3, 1, "2026-12-13T18:00:05.000Z"),
  episode(31, 3, 2, "2026-12-13T18:00:20.000Z"),
  episode(32, 3, 3, "2026-12-13T18:00:40.000Z"),
];
const ratings: TraktRating[] = [
  { rating: 8, type: "season", show, season: { number: 1 } },
  { rating: 7, type: "movie", movie: { ids: { tmdb: 502 } } },
  { rating: 3, type: "movie", movie: { ids: { tmdb: 999 } } },
];
const EPISODES: Record<string, number> = { "season:6001:1": 3, "season:6001:2": 2, "season:6001:3": 3 };

describe("a Trakt connection's titles", () => {
  const file = traktFile(history, relevantRatings(ratings, history), "Europe/Istanbul");
  const plan = traktTitles(file, (key) => EPISODES[key], { movies: true, series: true, useDay: new Set(), timeZone: "Europe/Istanbul" });
  const titles = sinceConnection(plan, since);

  it("are the films played and the seasons finished since connecting, dated, without Trakt's time", () => {
    expect(titles.map((title) => [title.key, title.watches.map((watch) => [watch.key, watch.day, watch.rating])])).toEqual([
      ["movie:502", [["trakt:history:2", "2026-12-11", 7]]],
      ["season:6001:1", [["trakt:season:6001:1#1", "2026-12-12", 8]]],
      ["season:6001:3", [["trakt:season:6001:3#1", "2026-12-13", null]]],
    ]);
    expect(titles.flatMap((title) => title.watches).every((watch) => watch.at === undefined)).toBe(true);
  });

  it("only the series when films aren't chosen", () => {
    const series = traktTitles(file, (key) => EPISODES[key], { movies: false, series: true, useDay: new Set(), timeZone: "Europe/Istanbul" });
    expect(sinceConnection(series, since).map((title) => title.key)).toEqual(["season:6001:1", "season:6001:3"]);
  });
});

describe("what a sync reads of Trakt", () => {
  it("is the whole history of each series with an episode since", () => {
    expect(showsOf(history)).toEqual([99]);
    expect(showsOf(history.filter((item) => item.type === "movie"))).toEqual([]);
  });

  it("keeps only the ratings of what the history holds", () => {
    expect(relevantRatings(ratings, history).map((rating) => rating.rating)).toEqual([8, 7]);
  });

  it("reads nothing again while Trakt's last activities stay as they were", () => {
    const activities = { movies: { watched_at: "a", rated_at: "b" }, episodes: { watched_at: "c" }, seasons: { rated_at: "d" }, shows: { rated_at: "e" } };
    const series = activityMarks(activities, ["tv"]);
    expect(series).toEqual({ series: "c|d|e" });
    expect(sameMarks(series, { series: "c|d|e" })).toBe(true);
    expect(sameMarks(series, {})).toBe(false);
    expect(sameMarks(activityMarks(activities, ["movie", "tv"]), series)).toBe(false);
    expect(activityMarks(null, ["movie"])).toEqual({ movies: "|" });
  });

  it("renews tokens with less than an hour left, or run out", () => {
    const now = Date.parse("2026-12-15T00:00:00Z");
    expect(needsRefresh({ access: "a", refresh: "r", expiresAt: now + 86_400_000 }, now)).toBe(false);
    expect(needsRefresh({ access: "a", refresh: "r", expiresAt: now + 1_800_000 }, now)).toBe(true);
    expect(needsRefresh({ access: "a", refresh: "r", expiresAt: now - 1 }, now)).toBe(true);
  });

  it("brings what the person chose: films, series, at least one", () => {
    expect(readMedia(["tv", "x"])).toEqual(["tv"]);
    expect(readMedia(["tv", "movie"])).toEqual(["movie", "tv"]);
    expect(readMedia([])).toBeNull();
  });
});
