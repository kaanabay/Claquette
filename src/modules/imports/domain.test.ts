import { describe, expect, it } from "vitest";
import { parseCsv, tableAt } from "./csv";
import {
  cleanNote,
  describeUpdate,
  filmKey,
  goodreadsRating,
  letterboxdRating,
  planTitle,
  readDay,
  summarize,
  titlesToMatch,
  batches,
  type ExistingRow,
  type SourceWatch,
} from "./domain";

describe("parseCsv", () => {
  it("reads quoted commas, quotes and line breaks, with a BOM and CRLF", () => {
    const rows = parseCsv('﻿Name,Review\r\n"Stalker, 1979","Bir ""oda"".\nİkinci satır"\r\nAyna,\r\n');
    expect(rows).toEqual([
      ["Name", "Review"],
      ["Stalker, 1979", 'Bir "oda".\nİkinci satır'],
      ["Ayna", ""],
    ]);
  });

  it("finds columns by name, without case, and stops at an empty line", () => {
    const table = tableAt(parseCsv("Name,Watched Date\nStalker,2026-01-02\n\nPosition,Name\n1,Ayna"));
    expect(table.rows.map((row) => row.get("watched date"))).toEqual(["2026-01-02"]);
    expect(table.rows[0].get("Missing", "Name")).toBe("Stalker");
  });
});

describe("values", () => {
  it("maps Letterboxd half stars and Goodreads stars onto 1–10", () => {
    expect(letterboxdRating("4.5")).toBe(9);
    expect(letterboxdRating("0.5")).toBe(1);
    expect(letterboxdRating("")).toBeNull();
    expect(goodreadsRating("4")).toBe(8);
    expect(goodreadsRating("0")).toBeNull();
  });

  it("reads days in both sites' forms and refuses impossible ones", () => {
    expect(readDay("2023-05-14")).toBe("2023-05-14");
    expect(readDay("2023/5/4")).toBe("2023-05-04");
    expect(readDay("2023-02-30")).toBeNull();
    expect(readDay("")).toBeNull();
  });

  it("turns a review into a note: line breaks kept, tags and entities out", () => {
    expect(cleanNote("İlk<br/>ikinci &amp; <i>son</i>")).toBe("İlk\nikinci & son");
    expect(cleanNote("  ")).toBeNull();
    expect(cleanNote("x".repeat(20000))?.length).toBe(10000);
  });

  it("keys a film by its folded name and year", () => {
    expect(filmKey("Amélie", 2001)).toBe(filmKey("amelie", 2001));
    expect(filmKey("Stalker", 1979)).not.toBe(filmKey("Stalker", 2022));
  });
});

const watch = (key: string, day: string | null, extra: Partial<SourceWatch> = {}): SourceWatch => ({ key, day, rating: null, rewatch: false, note: null, ...extra });
const row = (id: string, day: string | null, extra: Partial<ExistingRow> = {}): ExistingRow => ({ id, day, rating: null, rewatch: false, note: null, importKey: null, ...extra });

describe("planTitle", () => {
  it("adds every watch when the person has nothing of the title", () => {
    const plan = planTitle([watch("a", "2026-01-01", { rating: 8 }), watch("b", "2026-03-01")], []);
    expect(plan.inserts.map((insert) => [insert.key, insert.rewatch])).toEqual([
      ["a", false],
      ["b", true],
    ]);
    expect(plan.updates).toEqual([]);
  });

  it("pairs a watch with a row logged in Claquette on the same day; the source's values win", () => {
    const plan = planTitle([watch("a", "2026-01-01", { rating: 9, note: "LB" })], [row("r", "2026-01-01", { rating: 6, note: "C" })]);
    expect(plan.inserts).toEqual([]);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].set).toEqual({ rating: 9, note: "LB", importKey: "a" });
    expect(describeUpdate(plan.updates[0])).toEqual(["puan 3 → 4,5 yıldız", "not değişiyor"]);
  });

  it("keeps what the source doesn't know", () => {
    const plan = planTitle([watch("a", "2026-01-01")], [row("r", "2026-01-01", { rating: 6, note: "C", rewatch: true })]);
    expect(plan.updates[0].set).toEqual({ importKey: "a" });
    expect(plan.updates[0].fields).toEqual([]);
  });

  it("pairs the nearest row within a week and moves it to the source's day; farther is another watch", () => {
    const plan = planTitle(
      [watch("a", "2026-01-10"), watch("b", "2026-03-01")],
      [row("r1", "2026-01-13"), row("r2", "2026-01-08"), row("r3", "2026-02-01")],
    );
    expect(plan.updates.map((update) => [update.row.id, update.set.day])).toEqual([["r2", "2026-01-10"]]);
    expect(plan.inserts.map((insert) => [insert.key, insert.rewatch])).toEqual([["b", true]]);
  });

  it("finds the rows the same file wrote before, even on a changed day, and never pairs another import's row by day", () => {
    const plan = planTitle([watch("a", "2026-01-05", { rating: 10 })], [row("r", "2026-01-01", { importKey: "a", rating: 8 }), row("o", "2026-01-05", { importKey: "other" })]);
    expect(plan.updates.map((update) => [update.row.id, update.set])).toEqual([["r", { day: "2026-01-05", rating: 10 }]]);
    expect(plan.inserts).toEqual([]);
  });

  it("adds a watch without a day only when the title has no other row", () => {
    expect(planTitle([watch("w", null, { rating: 7 })], []).inserts.map((insert) => insert.day)).toEqual([null]);
    const plan = planTitle([watch("w", null, { rating: 7 })], [row("r", "2026-01-01", { rating: 4 })]);
    expect(plan.inserts).toEqual([]);
    expect(plan.updates.map((update) => update.set)).toEqual([{ rating: 7 }]);
  });

  it("gives the film's rating to the latest row, unless that row's own watch has one", () => {
    const rated = planTitle([watch("d", "2026-02-01", { rating: 6 }), watch("w", null, { rating: 9 })], []);
    expect(rated.inserts.map((insert) => [insert.key, insert.rating])).toEqual([["d", 6]]);
    const unrated = planTitle([watch("d", "2026-02-01"), watch("w", null, { rating: 9, note: "N" })], [row("old", "2025-01-01")]);
    expect(unrated.inserts.map((insert) => [insert.key, insert.rating, insert.note, insert.rewatch])).toEqual([["d", 9, "N", true]]);
    expect(unrated.updates).toEqual([]);
  });
});

describe("file helpers", () => {
  const file = {
    source: "letterboxd" as const,
    titles: [
      { key: "a", mediaType: "movie" as const, title: "A", year: 2000, creators: [], isbns: [], watches: [watch("a1", "2026-01-01", { rating: 8, note: "n" }), watch("a2", null)] },
      { key: "b", mediaType: "movie" as const, title: "B", year: 2001, creators: [], isbns: [], watches: [watch("b1", null)] },
      { key: "c", mediaType: "movie" as const, title: "C", year: 2002, creators: [], isbns: [], watches: [] },
      { key: "d", mediaType: "movie" as const, title: "D", year: 2003, creators: [], isbns: [], watches: [] },
    ],
    lists: [{ key: "l", title: "L", description: null, items: [{ titleKey: "c", note: null }], suggested: true }],
  };

  it("counts what a file brings and which titles to look up", () => {
    expect(summarize(file)).toEqual({ titles: 2, dated: 1, undated: 1, ratings: 1, notes: 1 });
    expect(titlesToMatch(file, new Set()).map((title) => title.key)).toEqual(["a", "b"]);
    expect(titlesToMatch(file, new Set(["l"])).map((title) => title.key)).toEqual(["a", "b", "c"]);
  });

  it("cuts batches by count and by size", () => {
    expect(batches([1, 2, 3, 4, 5], 2).map((batch) => batch.length)).toEqual([2, 2, 1]);
    expect(batches(["x".repeat(30), "y".repeat(30), "z"], 10, 40).map((batch) => batch.length)).toEqual([1, 2]);
  });
});
