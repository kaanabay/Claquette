import { describe, expect, it } from "vitest";
import { parseCsv, tableAt } from "./csv";
import {
  cleanNote,
  describeConflict,
  describeUpdate,
  filmKey,
  goodreadsRating,
  letterboxdRating,
  noteHash,
  planTitle,
  readDay,
  summarize,
  titlesToMatch,
  batches,
  type ExistingRow,
  type SourceWatch,
  type WatchLink,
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
    expect(cleanNote("It&#39;s &#x27;good&#x27; &#xZZ; &#99999999; &lt;3")).toBe("It's 'good' &#xZZ; &#99999999; <3");
    expect(cleanNote("  ")).toBeNull();
    expect(cleanNote("x".repeat(20000))?.length).toBe(10000);
  });

  it("keys a film by its folded name and year", () => {
    expect(filmKey("Amélie", 2001)).toBe(filmKey("amelie", 2001));
    expect(filmKey("Stalker", 1979)).not.toBe(filmKey("Stalker", 2022));
  });
});

const watch = (key: string, day: string | null, extra: Partial<SourceWatch> = {}): SourceWatch => ({ key, day, rating: null, rewatch: false, note: null, ...extra });
const row = (id: string, day: string | null, extra: Partial<ExistingRow> = {}): ExistingRow => ({ id, day, rating: null, rewatch: false, note: null, importKey: null, sources: [], ...extra });
const LB = "letterboxd" as const;
const link = (entryId: string, seen: Partial<WatchLink["seen"]> | null = null, merged = false): WatchLink => ({
  entryId,
  merged,
  seen: seen ? { day: null, rating: null, rewatch: false, note: null, ...seen } : null,
});

describe("planTitle", () => {
  it("adds every watch when the person has nothing of the title, and links each to its new row", () => {
    const plan = planTitle(LB, [watch("a", "2026-01-01", { rating: 8 }), watch("b", "2026-03-01")], []);
    expect(plan.inserts.map((insert) => [insert.key, insert.rewatch])).toEqual([
      ["a", false],
      ["b", true],
    ]);
    expect(plan.updates).toEqual([]);
    expect(plan.links.map((write) => [write.key, write.insertKey, write.merged, write.seen.rating, write.seen.rewatch])).toEqual([
      ["a", "a", false, 8, false],
      ["b", "b", false, null, false],
    ]);
  });

  it("pairs a watch with a row logged in Claquette on the same day; where both have values, the person picks", () => {
    const rows = [row("r", "2026-01-01", { rating: 6, note: "C" })];
    const plan = planTitle(LB, [watch("a", "2026-01-01", { rating: 9, note: "LB" })], rows);
    expect(plan.inserts).toEqual([]);
    expect(plan.updates[0].set).toEqual({ rating: 9, note: "LB", importKey: "a" });
    expect(describeUpdate(plan.updates[0])).toEqual([]);
    expect(plan.conflicts.map((conflict) => [conflict.key, describeConflict(conflict)])).toEqual([["a", ["puan 3 / 4,5 yıldız", "not farklı"]]]);
    const kept = planTitle(LB, [watch("a", "2026-01-01", { rating: 9, note: "LB", keep: true })], rows);
    expect(kept.updates[0].set).toEqual({ importKey: "a" });
    expect(kept.conflicts).toHaveLength(1);
  });

  it("fills what Claquette doesn't have without asking, and keeps what the source doesn't know", () => {
    const filled = planTitle(LB, [watch("a", "2026-01-01", { rating: 8, rewatch: true })], [row("r", "2026-01-01", { note: "C" })]);
    expect(filled.updates[0].set).toEqual({ rating: 8, rewatch: true, importKey: "a" });
    expect(describeUpdate(filled.updates[0])).toEqual(["puan yok → 4 yıldız", "“Yeniden” işareti ekleniyor"]);
    expect(filled.conflicts).toEqual([]);
    const plan = planTitle(LB, [watch("a", "2026-01-01")], [row("r", "2026-01-01", { rating: 6, note: "C", rewatch: true })]);
    expect(plan.updates[0].set).toEqual({ importKey: "a" });
    expect(plan.updates[0].fields).toEqual([]);
  });

  it("pairs the nearest row within a week (its day is a conflict); farther is another watch", () => {
    const plan = planTitle(LB, [watch("a", "2026-01-10"), watch("b", "2026-03-01")], [row("r1", "2026-01-13"), row("r2", "2026-01-08"), row("r3", "2026-02-01")]);
    expect(plan.updates.map((update) => [update.row.id, update.set.day, update.conflicts])).toEqual([["r2", "2026-01-10", ["day"]]]);
    expect(plan.inserts.map((insert) => [insert.key, insert.rewatch])).toEqual([["b", true]]);
  });

  it("finds a row by its link even on a changed day; one the person deleted stays away", () => {
    const links = new Map([
      ["a", link("r", { day: "2026-01-01", rating: 8 })],
      ["gone", link("deleted", { day: "2026-02-01" })],
    ]);
    const plan = planTitle(LB, [watch("a", "2026-01-05", { rating: 8 }), watch("gone", "2026-02-01")], [row("r", "2026-01-01", { rating: 8, importKey: "a", sources: [LB] })], links);
    expect(plan.updates.map((update) => [update.row.id, update.set, update.conflicts])).toEqual([["r", { day: "2026-01-05" }, []]]);
    expect(plan.inserts).toEqual([]);
    expect(plan.dismissed).toEqual(["gone"]);
    expect(plan.links.map((write) => write.key)).toEqual(["a"]);
  });

  it("counts a deleted row once: the undated watch whose values went to it stays away silently", () => {
    const links = new Map([
      ["d", link("gone", { day: "2026-01-01" })],
      ["w", link("gone", { rating: 6 }, true)],
    ]);
    const plan = planTitle(LB, [watch("d", "2026-01-01"), watch("w", null, { rating: 6 })], [], links);
    expect([plan.inserts, plan.updates, plan.dismissed]).toEqual([[], [], ["d"]]);
  });

  it("keeps an edit made in Claquette while the source's value stays the same; a change on both sides is a conflict", () => {
    const edited = row("r", "2026-01-01", { rating: 6, note: "Benim", importKey: "a", sources: [LB] });
    const seen = { day: "2026-01-01", rating: 8, note: noteHash("LB") };
    const same = planTitle(LB, [watch("a", "2026-01-01", { rating: 8, note: "LB" })], [edited], new Map([["a", link("r", seen)]]));
    expect(same.updates).toEqual([]);
    expect(same.conflicts).toEqual([]);
    const untouched = row("r", "2026-01-01", { rating: 8, note: "LB", importKey: "a", sources: [LB] });
    const changedThere = planTitle(LB, [watch("a", "2026-01-01", { rating: 10, note: "LB 2" })], [untouched], new Map([["a", link("r", seen)]]));
    expect(changedThere.updates.map((update) => [update.set, update.conflicts])).toEqual([[{ rating: 10, note: "LB 2" }, []]]);
    const both = planTitle(LB, [watch("a", "2026-01-01", { rating: 10, keep: true })], [edited], new Map([["a", link("r", seen)]]));
    expect(both.conflicts.map((conflict) => conflict.fields.map((field) => [field.field, field.ours, field.theirs]))).toEqual([[["rating", 6, 10]]]);
    expect(both.updates).toEqual([]);
  });

  it("finds rows written before links were kept by their import key", () => {
    const plan = planTitle(LB, [watch("a", "2026-01-05", { rating: 10 })], [row("r", "2026-01-01", { importKey: "a", rating: 8, sources: [LB] })]);
    expect(plan.updates.map((update) => [update.row.id, update.set])).toEqual([["r", { day: "2026-01-05", rating: 10 }]]);
  });

  it("pairs another source's row like the person's own, and leaves its key alone", () => {
    const lbRow = row("r", "2026-01-02", { rating: 8, importKey: "letterboxd:diary:x", sources: [LB] });
    const plan = planTitle("trakt", [watch("trakt:history:1", "2026-01-01", { keep: true })], [lbRow]);
    expect(plan.inserts).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.links.map((write) => [write.key, write.entryId, write.merged])).toEqual([["trakt:history:1", "r", false]]);
  });

  it("pairs a row of the same source under another key only on its day: near it is another watch", () => {
    const old = row("r", "2020-05-14", { importKey: "goodreads:read:7", sources: ["goodreads"] });
    const renamed = planTitle("goodreads", [watch("goodreads:read:7:1", "2020-05-14")], [old]);
    expect(renamed.updates.map((update) => update.set)).toEqual([{ importKey: "goodreads:read:7:1" }]);
    const reread = planTitle("goodreads", [watch("goodreads:read:7:2", "2026-10-01", { rewatch: true })], [old], new Map([["goodreads:read:7", link("r")]]));
    expect(reread.inserts.map((insert) => [insert.key, insert.rewatch])).toEqual([["goodreads:read:7:2", true]]);
    expect(reread.updates).toEqual([]);
    const near = planTitle("trakt", [watch("trakt:history:2", "2026-01-03")], [row("t", "2026-01-01", { importKey: "trakt:history:1", sources: ["trakt"] })]);
    expect(near.inserts.map((insert) => insert.key)).toEqual(["trakt:history:2"]);
  });

  it("gives a first watch with a day the row that had none, and the undated watch's rating goes along", () => {
    const watched = row("r", null, { rating: 8, importKey: "letterboxd:watched:x", sources: [LB] });
    const links = new Map([["letterboxd:watched:x", link("r", { rating: 8 })]]);
    const plan = planTitle(LB, [watch("letterboxd:diary:1", "2026-02-01"), watch("letterboxd:watched:x", null, { rating: 8 })], [watched], links);
    expect(plan.inserts).toEqual([]);
    expect(plan.updates.map((update) => [update.row.id, update.set, update.conflicts])).toEqual([["r", { day: "2026-02-01", importKey: "letterboxd:diary:1" }, []]]);
    expect(plan.links.map((write) => [write.key, write.entryId, write.merged])).toEqual([
      ["letterboxd:watched:x", "r", true],
      ["letterboxd:diary:1", "r", false],
    ]);
    const again = planTitle(LB, [watch("letterboxd:diary:1", "2026-03-01", { rewatch: true })], [row("u", null)]);
    expect(again.inserts.map((insert) => insert.key)).toEqual(["letterboxd:diary:1"]);
  });

  it("adds a watch without a day only when the title has no other row", () => {
    expect(planTitle(LB, [watch("w", null, { rating: 7 })], []).inserts.map((insert) => insert.day)).toEqual([null]);
    const plan = planTitle(LB, [watch("w", null, { rating: 7 })], [row("r", "2026-01-01", { rating: 4 })]);
    expect(plan.inserts).toEqual([]);
    expect(plan.updates.map((update) => update.set)).toEqual([{ rating: 7 }]);
    expect(plan.links.map((write) => [write.key, write.entryId, write.merged])).toEqual([["w", "r", true]]);
    const deleted = planTitle(LB, [watch("w", null, { rating: 7 })], [], new Map([["w", link("gone", { rating: 7 }, true)]]));
    expect([deleted.inserts, deleted.dismissed]).toEqual([[], ["w"]]);
  });

  it("gives the film's rating to the latest row, unless that row's own watch has one", () => {
    const rated = planTitle(LB, [watch("d", "2026-02-01", { rating: 6 }), watch("w", null, { rating: 9 })], []);
    expect(rated.inserts.map((insert) => [insert.key, insert.rating])).toEqual([["d", 6]]);
    const unrated = planTitle(LB, [watch("d", "2026-02-01"), watch("w", null, { rating: 9, note: "N" })], [row("old", "2025-01-01")]);
    expect(unrated.inserts.map((insert) => [insert.key, insert.rating, insert.note, insert.rewatch])).toEqual([["d", 9, "N", true]]);
    expect(unrated.updates).toEqual([]);
    expect(unrated.links.find((write) => write.key === "d")?.seen.rating).toBeNull();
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
