import { describe, expect, it } from "vitest";
import { countTypes, deletedNotice, diarySnapshotSchema, entryIsVisible, groupByMonth, isRewatch, loggedNotice, monthLabel } from "./domain";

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
