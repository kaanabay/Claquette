import { describe, expect, it } from "vitest";
import {
  changeLevel,
  isDefaultSort,
  monthCounts,
  nextLevel,
  peopleCounts,
  personLabel,
  ratingCounts,
  sortRows,
  yearCounts,
  type SortValues,
} from "./browse";

let clock = 0;
const row = (id: string, values: Partial<SortValues> = {}) => {
  clock += 1;
  return { id, sort: { day: null, created: clock, rating: null, title: id, year: null, person: null, ...values } };
};
const ids = (rows: readonly { id: string }[]) => rows.map((one) => one.id);

describe("sortRows", () => {
  const a = row("a", { day: "2026-03-01", rating: 10 });
  const b = row("b", { day: "2026-01-15", rating: 10 });
  const c = row("c", { day: "2026-02-01", rating: 7 });
  const d = row("d", { day: "2025-12-31" });
  const e = row("e", { rating: 9 });

  it("keeps the diary's order by default: newest day first, rows without a day last", () => {
    expect(ids(sortRows([d, a, e, c, b], [{ key: "day", dir: "desc" }]))).toEqual(["a", "c", "b", "d", "e"]);
  });

  it("puts rows without a day last when the oldest come first too", () => {
    expect(ids(sortRows([e, a, d], [{ key: "day", dir: "asc" }]))).toEqual(["d", "a", "e"]);
  });

  it("breaks a tie by the oldest day first", () => {
    expect(ids(sortRows([a, c, b, d, e], [{ key: "rating", dir: "desc" }]))).toEqual(["b", "a", "e", "c", "d"]);
  });

  it("chains orders like ORDER BY rating DESC, day DESC", () => {
    expect(
      ids(
        sortRows(
          [b, a, c],
          [
            { key: "rating", dir: "desc" },
            { key: "day", dir: "desc" },
          ],
        ),
      ),
    ).toEqual(["a", "b", "c"]);
  });

  it("leaves unrated rows last whichever way ratings go", () => {
    expect(ids(sortRows([d, c, a], [{ key: "rating", dir: "asc" }]))).toEqual(["c", "a", "d"]);
  });

  it("orders names the Turkish way, case and accents aside", () => {
    const rows = [row("Zeytin"), row("çay"), row("Ceviz"), row("ışık"), row("İncir"), row("Kiraz")];
    expect(ids(sortRows(rows, [{ key: "title", dir: "asc" }]))).toEqual(["Ceviz", "çay", "ışık", "İncir", "Kiraz", "Zeytin"]);
  });

  it("orders by release year and by the first person", () => {
    const old = row("old", { year: 1972, person: "Andrei Tarkovsky" });
    const fresh = row("fresh", { year: 2024, person: "Agnès Varda" });
    const unknown = row("unknown");
    expect(ids(sortRows([old, unknown, fresh], [{ key: "year", dir: "desc" }]))).toEqual(["fresh", "old", "unknown"]);
    expect(ids(sortRows([old, unknown, fresh], [{ key: "person", dir: "asc" }]))).toEqual(["fresh", "old", "unknown"]);
  });

  it("falls back to the order rows were written in", () => {
    const first = row("first", { day: "2026-05-05" });
    const second = row("second", { day: "2026-05-05" });
    expect(ids(sortRows([first, second], [{ key: "day", dir: "desc" }]))).toEqual(["second", "first"]);
    const twin = row("twin", { day: "2026-05-05", title: "first" });
    expect(ids(sortRows([twin, first], [{ key: "title", dir: "asc" }]))).toEqual(["first", "twin"]);
  });
});

describe("sort levels", () => {
  it("knows the default order", () => {
    expect(isDefaultSort([{ key: "day", dir: "desc" }])).toBe(true);
    expect(isDefaultSort([{ key: "day", dir: "asc" }])).toBe(false);
    expect(isDefaultSort([{ key: "day", dir: "desc" }, { key: "rating", dir: "desc" }])).toBe(false);
  });

  it("starts a new level with a key not used yet, the day oldest first", () => {
    expect(nextLevel([{ key: "rating", dir: "desc" }])).toEqual({ key: "day", dir: "asc" });
    expect(nextLevel([{ key: "day", dir: "desc" }])).toEqual({ key: "rating", dir: "desc" });
    expect(
      nextLevel([
        { key: "day", dir: "desc" },
        { key: "rating", dir: "desc" },
        { key: "title", dir: "asc" },
      ]),
    ).toBeNull();
  });

  it("drops another level of the same key when one changes to it", () => {
    expect(
      changeLevel(
        [
          { key: "rating", dir: "desc" },
          { key: "day", dir: "asc" },
        ],
        0,
        { key: "day", dir: "desc" },
      ),
    ).toEqual([{ key: "day", dir: "desc" }]);
  });
});

describe("filter choices", () => {
  const keys = [
    { day: "2026-03-01", rating: 10 },
    { day: "2026-03-20", rating: 8 },
    { day: "2026-11-02", rating: null },
    { day: "2025-07-07", rating: 10 },
    { day: null, rating: null },
    {},
  ];

  it("counts the years, newest first, and the rows without a day", () => {
    expect(yearCounts(keys)).toEqual({
      years: [
        { year: "2026", count: 3 },
        { year: "2025", count: 1 },
      ],
      undated: 1,
    });
  });

  it("counts a year's months, January first", () => {
    expect(monthCounts(keys, "2026")).toEqual([
      { month: "03", count: 2 },
      { month: "11", count: 1 },
    ]);
  });

  it("counts the ratings, highest first", () => {
    expect(ratingCounts(keys)).toEqual({
      ratings: [
        { rating: 10, count: 2 },
        { rating: 8, count: 1 },
      ],
      rated: 3,
      unrated: 2,
    });
  });

  it("suggests the people with the most rows first", () => {
    const rows = [{ creators: ["Agnès Varda"] }, { creators: ["Andrei Tarkovsky", " Agnès Varda "] }, { creators: ["Andrei Tarkovsky", ""] }, { creators: ["Wim Wenders"] }];
    expect(peopleCounts(rows)).toEqual([
      { name: "Agnès Varda", count: 2 },
      { name: "Andrei Tarkovsky", count: 2 },
      { name: "Wim Wenders", count: 1 },
    ]);
    expect(peopleCounts(rows, 1)).toHaveLength(1);
  });

  it("calls the people by the type's word", () => {
    const labels = { movie: "Yönetmen", book: "Yazar", album: "Sanatçı", song: "Sanatçı", tv: "Yaratıcı" };
    expect(personLabel([{ slug: "movie" }, { slug: "book" }], labels, "book")).toBe("Yazar");
    expect(personLabel([{ slug: "movie" }, { slug: "book" }, { slug: "album" }, { slug: "song" }], labels, null)).toBe("Yönetmen, yazar, sanatçı");
    expect(personLabel([{ slug: "movie" }, { slug: "book" }, { slug: "album" }, { slug: "tv" }], labels, null)).toBe("Yönetmen, yazar, sanatçı…");
  });
});
