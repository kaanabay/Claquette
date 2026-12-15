import { describe, expect, it } from "vitest";
import { dayIn, isTraktFile, looksLikeTrakt, readTrakt, seasonWatches, traktTitles } from "./trakt";

const TZ = "Europe/Istanbul";
const movie = (id: number, at: string, tmdb: number | null, title = "Fargo", year = 1996) => ({
  id,
  watched_at: at,
  action: "watch",
  type: "movie",
  movie: { title, year, ids: { trakt: tmdb ?? 1, tmdb } },
});
const episode = (id: number, at: string, show: number, season: number, number: number, title = "Lost") => ({
  id,
  watched_at: at,
  action: "scrobble",
  type: "episode",
  episode: { season, number },
  show: { title, year: 2004, ids: { trakt: show, tmdb: show } },
});

// A season of three episodes watched through twice, a half-watched one, a special, and a catch-up minute.
const history = [
  movie(1, "2024-08-13T22:30:00.000Z", 275),
  movie(2, "2025-01-05T20:00:00.000Z", 275),
  movie(3, "2014-07-17T21:05:10.000Z", 550, "Fight Club", 1999),
  episode(10, "2020-01-01T20:00:00.000Z", 4607, 1, 1),
  episode(11, "2020-01-02T20:00:00.000Z", 4607, 1, 2),
  episode(12, "2020-01-03T20:00:00.000Z", 4607, 1, 3),
  episode(13, "2023-05-01T20:00:00.000Z", 4607, 1, 1),
  episode(14, "2023-05-02T20:00:00.000Z", 4607, 1, 2),
  episode(15, "2023-05-03T21:30:00.000Z", 4607, 1, 3),
  episode(16, "2021-01-01T20:00:00.000Z", 4607, 2, 1),
  episode(17, "2021-01-01T20:00:00.000Z", 4607, 0, 1),
  episode(18, "2014-07-17T21:05:40.000Z", 1399, 1, 1, "Game of Thrones"),
  episode(19, "2014-07-17T21:05:40.000Z", 1399, 1, 2, "Game of Thrones"),
  episode(20, "2014-07-17T21:05:50.000Z", 1396, 1, 1, "Breaking Bad"),
];
const files = new Map([
  ["trakt-export/watched-history-1.json", JSON.stringify(history.slice(0, 7))],
  ["trakt-export/watched-history-2.json", JSON.stringify(history.slice(7))],
  ["trakt-export/watched-movies.json", JSON.stringify([{ movie: { title: "Stalker", year: 1979, ids: { trakt: 9, tmdb: 1398 } } }])],
  [
    "trakt-export/ratings-movies.json",
    JSON.stringify([
      { rated_at: "2025-01-06T00:00:00.000Z", rating: 9, type: "movie", movie: { title: "Fargo", year: 1996, ids: { tmdb: 275 } } },
      { rated_at: "2025-01-06T00:00:00.000Z", rating: 7, type: "movie", movie: { title: "Solaris", year: 1972, ids: { tmdb: 593 } } },
    ]),
  ],
  ["trakt-export/ratings-shows.json", JSON.stringify([{ rated_at: "2025-01-06T00:00:00.000Z", rating: 10, type: "show", show: { title: "Lost", ids: { tmdb: 4607 } } }])],
  ["trakt-export/user-profile.json", JSON.stringify({ username: "gizli" })],
]);

describe("reading a Trakt export", () => {
  it("reads only the history, watched films and ratings", () => {
    expect(isTraktFile("trakt-export/watched-history-12.json")).toBe(true);
    expect(isTraktFile("ratings-shows.json")).toBe(true);
    expect(isTraktFile("trakt-export/user-profile.json")).toBe(false);
    expect(isTraktFile("network-followers.json")).toBe(false);
    expect(looksLikeTrakt(files)).toBe(true);
    expect(looksLikeTrakt(new Map([["diary.csv", ""]]))).toBe(false);
  });

  it("reads days where the person is", () => {
    expect(dayIn("2024-08-13T22:30:00.000Z", TZ)).toBe("2024-08-14");
    expect(dayIn("2024-08-13T20:30:00.000Z", TZ)).toBe("2024-08-13");
    expect(dayIn("nonsense", TZ)).toBeNull();
  });

  it("turns film plays into watches named by TMDB id, with the rating on the latest", () => {
    const file = readTrakt(files, TZ);
    expect(file.titles.map((title) => [title.key, title.tmdb, title.watches.map((watch) => [watch.key, watch.day, watch.rating])])).toEqual([
      ["movie:550", 550, [["trakt:history:3", "2014-07-18", null]]],
      ["movie:275", 275, [["trakt:history:1", "2024-08-14", null], ["trakt:history:2", "2025-01-05", 9]]],
      ["movie:1398", 1398, [["trakt:watched:movie:1398", null, null]]],
      ["movie:593", 593, [["trakt:watched:movie:593", null, 7]]],
    ]);
    expect(file.seasons?.map((season) => [season.key, season.plays.length, season.showRating])).toEqual([
      ["season:1399:1", 2, null],
      ["season:1396:1", 1, null],
      ["season:4607:1", 6, 10],
      ["season:4607:2", 1, 10],
    ]);
    expect(file.catchUp).toEqual(["2014-07-17T21:05"]);
  });

  it("finds a season finished once every episode is played, each time through", () => {
    const lost = readTrakt(files, TZ).seasons!.find((season) => season.key === "season:4607:1")!;
    expect(seasonWatches(lost, 3, TZ).watches.map((watch) => [watch.key, watch.day, watch.rewatch])).toEqual([
      ["trakt:season:4607:1#1", "2020-01-03", false],
      ["trakt:season:4607:1#2", "2023-05-04", true],
    ]);
    expect(seasonWatches(lost, 4, TZ)).toEqual({ partial: true, watches: [] });
    expect(seasonWatches(lost, 0, TZ).partial).toBe(true);
  });

  it("brings what the person picked; catch-up watches go undated unless their day is kept", () => {
    const file = readTrakt(files, TZ);
    const episodes = new Map([
      ["season:4607:1", 3],
      ["season:4607:2", 10],
      ["season:1399:1", 2],
    ]);
    const plan = traktTitles(file, (key) => episodes.get(key), { movies: true, series: true, useDay: new Set(), timeZone: TZ });
    expect(plan.titles.map((title) => title.key)).toEqual(["movie:550", "movie:275", "movie:1398", "movie:593", "season:1399:1", "season:4607:1"]);
    expect(plan.partial.map((title) => title.key)).toEqual(["season:4607:2"]);
    expect(plan.unknown).toBe(1);
    expect(plan.catchUp.map((watch) => [watch.key, watch.day])).toEqual([
      ["trakt:history:3", "2014-07-18"],
      ["trakt:season:1399:1#1", "2014-07-18"],
    ]);
    expect(plan.titles.find((title) => title.key === "movie:550")!.watches[0].day).toBeNull();
    // The series' rating goes to its last finished season.
    expect(plan.titles.find((title) => title.key === "season:4607:1")!.watches.map((watch) => watch.rating)).toEqual([null, 10]);

    const kept = traktTitles(file, (key) => episodes.get(key), { movies: false, series: true, useDay: new Set(["trakt:season:1399:1#1"]), timeZone: TZ });
    expect(kept.titles.map((title) => title.key)).toEqual(["season:1399:1", "season:4607:1"]);
    expect(kept.titles[0].watches[0].day).toBe("2014-07-18");
    expect(traktTitles(file, (key) => episodes.get(key), { movies: true, series: false, useDay: new Set(), timeZone: TZ }).partial).toEqual([]);
  });
});
