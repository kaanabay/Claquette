import { describe, expect, it } from "vitest";
import { countTypes, deletedNotice, diarySnapshotSchema, entryIsVisible, groupByMonth, isRewatch, loggedNotice, monthLabel, firstWatchSince, pairSharedFinishes, watchedSince } from "./domain";

describe("entryIsVisible", () => {
  it("shows the owner everything", () => {
    expect(entryIsVisible("owner", { listId: "l", listVisibility: "private", isPrivate: true })).toBe(true);
    expect(entryIsVisible("owner", { listId: null, listVisibility: null, isPrivate: true })).toBe(true);
  });

  it("follows the list a row was marked on, as the list is now", () => {
    expect(entryIsVisible("anyone", { listId: "l", listVisibility: "public", isPrivate: true })).toBe(true);
    expect(entryIsVisible("contact", { listId: "l", listVisibility: "private", isPrivate: false })).toBe(false);
  });

  it("shows a row on a list for contacts to the owner's contacts only", () => {
    expect(entryIsVisible("contact", { listId: "l", listVisibility: "contacts", isPrivate: false })).toBe(true);
    expect(entryIsVisible("anyone", { listId: "l", listVisibility: "contacts", isPrivate: false })).toBe(false);
  });

  it("follows the row's own flag without a list (logged directly, or the list deleted)", () => {
    expect(entryIsVisible("contact", { listId: null, listVisibility: null, isPrivate: false })).toBe(true);
    expect(entryIsVisible("contact", { listId: null, listVisibility: null, isPrivate: true })).toBe(false);
  });
});

describe("isRewatch", () => {
  it("is a rewatch when asked, or when an earlier day is logged", () => {
    expect(isRewatch(true, [], "2026-12-06")).toBe(true);
    expect(isRewatch(false, ["2026-03-01"], "2026-12-06")).toBe(true);
  });

  it("is not one on the first day, or before the logged ones", () => {
    expect(isRewatch(false, [], "2026-12-06")).toBe(false);
    expect(isRewatch(false, ["2026-12-06", "2026-12-20"], "2026-12-06")).toBe(false);
  });
});

describe("groupByMonth", () => {
  it("groups newest-first rows by month, keeping their order", () => {
    const rows = [{ day: "2026-12-06" }, { day: "2026-12-01" }, { day: "2026-11-30" }, { day: "2025-12-31" }];
    expect(groupByMonth(rows).map((group) => [group.label, group.rows.length])).toEqual([
      ["Aralık 2026", 2],
      ["Kasım 2026", 1],
      ["Aralık 2025", 1],
    ]);
  });

  it("names a month in Turkish", () => {
    expect(monthLabel("2027-01")).toBe("Ocak 2027");
    expect(groupByMonth([])).toEqual([]);
  });
});

describe("notices", () => {
  it("names a single item, counts several", () => {
    expect(loggedNotice(1, "Stalker")).toBe("“Stalker” günlüğüne eklendi.");
    expect(loggedNotice(3)).toBe("3 öge günlüğüne eklendi.");
    expect(deletedNotice("Stalker")).toBe("“Stalker” günlüğünden silindi.");
  });
});

describe("diarySnapshotSchema", () => {
  const snapshot = {
    id: "8f14e45f-ceea-467f-a0e4-2c1f1d8b0b0a",
    mediaItemId: "c9f0f895-fb98-4b91-9e3c-1d3c7f8a9b0c",
    watchedOn: "2026-12-06",
    rating: 8,
    rewatch: false,
    note: null,
    listId: null,
    isPrivate: false,
    createdAt: "2026-12-06T10:00:00.000Z",
  };

  it("takes a row back from the browser", () => {
    expect(diarySnapshotSchema.parse(snapshot).createdAt).toBeInstanceOf(Date);
  });

  it("refuses ratings off the scale and malformed days", () => {
    expect(diarySnapshotSchema.safeParse({ ...snapshot, rating: 11 }).success).toBe(false);
    expect(diarySnapshotSchema.safeParse({ ...snapshot, watchedOn: "06.12.2026" }).success).toBe(false);
  });
});

describe("countTypes", () => {
  it("counts rows per media type, most first", () => {
    const film = { media: { mediaType: "movie" }, type: { icon: "🎬", label: "Film" } };
    const book = { media: { mediaType: "book" }, type: { icon: "📚", label: "Kitap" } };
    expect(countTypes([book, film, film])).toEqual([
      { slug: "movie", label: "Film", icon: "🎬", count: 2 },
      { slug: "book", label: "Kitap", icon: "📚", count: 1 },
    ]);
  });
});

describe("pairSharedFinishes", () => {
  const row = (id: string, media: string, day: string | null) => ({ id, media: { id: media }, day });
  const finish = (id: string, media: string, day: string) => ({ id, media: { id: media }, day });
  const paired = (rows: ReturnType<typeof row>[], finishes: ReturnType<typeof finish>[]) =>
    Object.fromEntries([...pairSharedFinishes(rows, finishes)].map(([f, r]) => [f.id, r.id]));

  it("takes a row of the same item on the same day, or a few days off, as the same watch", () => {
    expect(paired([row("d1", "klute", "2026-12-03")], [finish("s1", "klute", "2026-12-03")])).toEqual({ s1: "d1" });
    expect(paired([row("d1", "network", "2026-11-15")], [finish("s1", "network", "2026-11-17")])).toEqual({ s1: "d1" });
    expect(paired([row("d1", "network", "2026-11-24")], [finish("s1", "network", "2026-11-17")])).toEqual({ s1: "d1" });
  });

  it("keeps a finish further away, or of another item, as its own watch", () => {
    expect(paired([row("d1", "network", "2026-11-25")], [finish("s1", "network", "2026-11-17")])).toEqual({});
    expect(paired([row("d1", "klute", "2026-11-17")], [finish("s1", "network", "2026-11-17")])).toEqual({});
  });

  it("picks the nearest row, the later on a tie", () => {
    const rows = [row("early", "x", "2026-11-10"), row("near", "x", "2026-11-16"), row("far", "x", "2026-11-22")];
    expect(paired(rows, [finish("s1", "x", "2026-11-15")])).toEqual({ s1: "near" });
    expect(paired([row("before", "x", "2026-11-13"), row("after", "x", "2026-11-17")], [finish("s1", "x", "2026-11-15")])).toEqual({ s1: "after" });
  });

  it("falls back to a row without a day", () => {
    expect(paired([row("undated", "x", null)], [finish("s1", "x", "2026-11-15")])).toEqual({ s1: "undated" });
    expect(paired([row("undated", "x", null), row("dated", "x", "2026-11-14")], [finish("s1", "x", "2026-11-15")])).toEqual({ s1: "dated" });
  });

  it("lets one row stand for the same item finished in two shared lists", () => {
    expect(paired([row("d1", "x", "2026-11-15")], [finish("a", "x", "2026-11-15"), finish("b", "x", "2026-11-16")])).toEqual({ a: "d1", b: "d1" });
  });
});

describe("watchedSince", () => {
  // Added late on 3 January, Turkish time.
  const added = new Date("2026-01-03T22:30:00+03:00");
  it("counts a watch on or after the day the item took its place, in Turkey's days", () => {
    expect(watchedSince("2026-01-03", added)).toBe(true);
    expect(watchedSince("2026-02-01", added)).toBe(true);
    expect(watchedSince("2026-01-04", new Date("2026-01-03T22:30:00Z"))).toBe(true); // 01:30 on the 4th in Turkey
    expect(watchedSince("2026-01-03", new Date("2026-01-03T22:30:00Z"))).toBe(false);
  });
  it("never counts an older watch, or one without a day", () => {
    expect(watchedSince("2026-01-02", added)).toBe(false);
    expect(watchedSince(null, added)).toBe(false);
  });
});

describe("firstWatchSince", () => {
  const added = new Date("2026-01-03T12:00:00+03:00");
  it("takes the earliest watch from that day on", () => {
    expect(firstWatchSince(["2026-02-01", "2025-12-30", "2026-01-03", null], added)).toBe("2026-01-03");
  });
  it("is null when every watch is older or undated", () => {
    expect(firstWatchSince(["2025-12-30", null], added)).toBeNull();
    expect(firstWatchSince([], added)).toBeNull();
  });
});
