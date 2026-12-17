import { describe, expect, it } from "vitest";
import { monthName, monthShort, parseYear, summaryLine, watchesIn, yearsOf, yearSummary, type YearRow } from "./year";

const film = { icon: "🎬", label: "Film" };
const book = { icon: "📚", label: "Kitap" };

let clock = 0;
const row = (
  id: string,
  day: string,
  overrides: Partial<Omit<YearRow, "media">> & { creators?: string[]; mediaType?: string } = {},
): YearRow & { key: string } => {
  const { creators = [], mediaType = overrides.type === book ? "book" : "movie", ...rest } = overrides;
  clock += 1;
  return {
    key: `${id}-${day}-${clock}`,
    day,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, clock)),
    media: { id, creators, mediaType },
    type: film,
    rating: null,
    rewatch: false,
    source: { kind: "diary" },
    ...rest,
  };
};

describe("yearsOf", () => {
  it("lists the years that have rows, newest first", () => {
    expect(yearsOf([row("a", "2025-03-01"), row("b", "2026-01-02"), row("c", "2025-12-31")])).toEqual(["2026", "2025"]);
    expect(yearsOf([])).toEqual([]);
  });
});

describe("watchesIn", () => {
  it("keeps the year's rows, oldest first", () => {
    const rows = [row("a", "2026-05-01"), row("b", "2025-12-31"), row("c", "2026-01-02")];
    expect(watchesIn(rows, "2026").map((watch) => watch.media.id)).toEqual(["c", "a"]);
  });

  it("counts one item on one day once, keeping the rated row, then the diary's", () => {
    const shared = row("a", "2026-03-01", { source: { kind: "shared" }, rating: 8 });
    const diary = row("a", "2026-03-01");
    expect(watchesIn([diary, shared], "2026")).toEqual([shared]);
    const ratedDiary = row("b", "2026-03-02", { rating: 6 });
    expect(watchesIn([row("b", "2026-03-02", { source: { kind: "shared" }, rating: 9 }), ratedDiary], "2026")).toEqual([ratedDiary]);
  });

  it("keeps a rewatch mark from the row it drops", () => {
    const watches = watchesIn([row("a", "2026-03-01", { rewatch: true }), row("a", "2026-03-01", { rating: 7, source: { kind: "shared" } })], "2026");
    expect(watches).toHaveLength(1);
    expect(watches[0]).toMatchObject({ rating: 7, rewatch: true });
  });

  it("keeps two days of the same item apart", () => {
    expect(watchesIn([row("a", "2026-03-01"), row("a", "2026-04-01", { rewatch: true })], "2026")).toHaveLength(2);
  });
});

describe("yearSummary", () => {
  it("is null for a year with nothing in it", () => {
    expect(yearSummary([row("a", "2025-03-01")], "2026")).toBeNull();
  });

  it("counts watches, items, rewatches and types", () => {
    const summary = yearSummary(
      [
        row("a", "2026-01-10"),
        row("a", "2026-06-10", { rewatch: true }),
        row("b", "2026-06-11", { type: book }),
        row("c", "2026-06-12"),
        row("d", "2025-06-12"),
      ],
      "2026",
    );
    expect(summary).toMatchObject({ year: "2026", watches: 4, items: 3, rewatches: 1 });
    expect(summary?.types).toEqual([
      { slug: "movie", icon: "🎬", label: "Film", count: 3 },
      { slug: "book", icon: "📚", label: "Kitap", count: 1 },
    ]);
  });

  it("spreads the watches over the months and finds the busiest", () => {
    const summary = yearSummary([row("a", "2026-01-10"), row("b", "2026-03-01"), row("c", "2026-03-31"), row("d", "2026-12-31")], "2026");
    expect(summary?.months).toEqual([1, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(summary?.busiestMonth).toEqual({ index: 2, count: 2 });
  });

  it("takes the earliest month of a tie", () => {
    expect(yearSummary([row("a", "2026-05-01"), row("b", "2026-02-01")], "2026")?.busiestMonth).toEqual({ index: 1, count: 1 });
  });

  it("averages the ratings and lists the best-rated items once each", () => {
    const summary = yearSummary(
      [
        row("a", "2026-01-10", { rating: 7 }),
        row("a", "2026-05-10", { rating: 9, rewatch: true }),
        row("b", "2026-02-01", { rating: 9 }),
        row("c", "2026-03-01", { rating: 4 }),
        row("d", "2026-03-02"),
      ],
      "2026",
    );
    expect(summary?.averageRating).toBe(7.3);
    expect(summary?.ratingCount).toBe(4);
    // A tie: the later watch first.
    expect(summary?.topRated.map((watch) => [watch.media.id, watch.rating, watch.day])).toEqual([
      ["a", 9, "2026-05-10"],
      ["b", 9, "2026-02-01"],
      ["c", 4, "2026-03-01"],
    ]);
  });

  it("has no average without ratings", () => {
    expect(yearSummary([row("a", "2026-01-10")], "2026")).toMatchObject({ averageRating: null, ratingCount: 0, topRated: [] });
  });

  it("names the people behind at least two different items", () => {
    const summary = yearSummary(
      [
        row("a", "2026-01-10", { creators: ["Andrei Tarkovsky"] }),
        row("a", "2026-02-10", { creators: ["Andrei Tarkovsky"], rewatch: true }),
        row("b", "2026-03-10", { creators: ["Andrei Tarkovsky", " "] }),
        row("c", "2026-04-10", { creators: ["Agnès Varda"] }),
        row("d", "2026-05-10", { creators: ["Agnès Varda"] }),
        row("e", "2026-06-10", { creators: ["Wim Wenders"] }),
      ],
      "2026",
    );
    expect(summary?.topCreators.map(({ name, count }) => ({ name, count }))).toEqual([
      { name: "Agnès Varda", count: 2 },
      { name: "Andrei Tarkovsky", count: 2 },
    ]);
  });

  it("lists a name's items once each, latest watch, in the year's order", () => {
    const later = row("a", "2026-08-10", { creators: ["Andrei Tarkovsky"], rewatch: true, rating: 9 });
    const other = row("b", "2026-03-10", { creators: ["Andrei Tarkovsky"] });
    const summary = yearSummary([row("a", "2026-01-10", { creators: ["Andrei Tarkovsky"] }), later, other, row("c", "2025-05-01", { creators: ["Andrei Tarkovsky"] })], "2026");
    expect(summary?.topCreators[0].works).toEqual([
      { row: other, times: 1 },
      { row: later, times: 2 },
    ]);
  });

  it("knows the first and the last of the year", () => {
    const first = row("a", "2026-01-02");
    const sameDayLater = row("b", "2026-11-30");
    const summary = yearSummary([row("c", "2026-11-30"), first, sameDayLater].reverse(), "2026");
    expect(summary?.first).toBe(first);
    expect(summary?.last.day).toBe("2026-11-30");
  });
});

describe("words", () => {
  it("names the months", () => {
    expect([monthName(0), monthName(7), monthShort(1), monthShort(11)]).toEqual(["Ocak", "Ağustos", "Şub", "Ara"]);
  });

  it("sums the year up in a line", () => {
    expect(
      summaryLine({
        watches: 4,
        types: [
          { slug: "movie", icon: "🎬", label: "Film", count: 3 },
          { slug: "book", icon: "📚", label: "Kitap", count: 1 },
        ],
      }),
    ).toBe("4 kayıt · 3 film · 1 kitap");
  });

  it("accepts a year from 2000 to this year only", () => {
    expect(parseYear("2026", "2026")).toBe("2026");
    expect(parseYear("1999", "2026")).toBeNull();
    expect(parseYear("2027", "2026")).toBeNull();
    expect(parseYear("26", "2026")).toBeNull();
    expect(parseYear("abcd", "2026")).toBeNull();
  });
});
