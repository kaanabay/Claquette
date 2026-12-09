import { describe, expect, it } from "vitest";
import {
  addedToListNotice,
  addTargetsOf,
  canViewList,
  describeItemCounts,
  holdingNote,
  isListLayout,
  isSameItemSet,
  layoutFor,
  orderLists,
  newListNotice,
  noTargetsNote,
} from "./domain";

describe("canViewList", () => {
  it("opens public lists to everyone and private ones to their owner", () => {
    expect(canViewList("public", "anyone")).toBe(true);
    expect(canViewList("private", "owner")).toBe(true);
    expect(canViewList("private", "contact")).toBe(false);
    expect(canViewList("private", "anyone")).toBe(false);
  });

  it("opens lists for contacts to the people sharing a group with the owner, signed in", () => {
    expect(canViewList("contacts", "owner")).toBe(true);
    expect(canViewList("contacts", "contact")).toBe(true);
    expect(canViewList("contacts", "anyone")).toBe(false);
  });
});

describe("layoutFor", () => {
  it("takes a pick in the address first, then the viewer's own, then the owner's", () => {
    expect(layoutFor("rows", "compact", "posters")).toBe("posters");
    expect(layoutFor("rows", "compact", undefined)).toBe("compact");
    expect(layoutFor("posters", null, undefined)).toBe("posters");
  });

  it("knows the layouts", () => {
    expect(isListLayout("compact")).toBe(true);
    expect(isListLayout("grid")).toBe(false);
    expect(isListLayout(undefined)).toBe(false);
  });
});

describe("orderLists", () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, n));
  const rows = [
    { title: "Top 10", position: 1, createdAt: day(1), updatedAt: day(9) },
    { title: "izlenecekler", position: 0, createdAt: day(2), updatedAt: day(3) },
    { title: "Top 2", position: null, createdAt: day(5), updatedAt: day(5) },
    { title: "Çocukluk", position: null, createdAt: day(7), updatedAt: day(4) },
  ];
  const titles = (order: Parameters<typeof orderLists>[1]) => orderLists(rows, order).map((row) => row.title);

  it("orders by last change, newest first", () => {
    expect(titles("updated")).toEqual(["Top 10", "Top 2", "Çocukluk", "izlenecekler"]);
  });

  it("orders by creation, newest first", () => {
    expect(titles("created")).toEqual(["Çocukluk", "Top 2", "izlenecekler", "Top 10"]);
  });

  it("orders titles in Turkish, numbers by value", () => {
    expect(titles("title")).toEqual(["Çocukluk", "izlenecekler", "Top 2", "Top 10"]);
  });

  it("puts lists without a place first (newest first), then the saved places", () => {
    expect(titles("manual")).toEqual(["Çocukluk", "Top 2", "izlenecekler", "Top 10"]);
  });

  it("does not change the rows it is given", () => {
    orderLists(rows, "title");
    expect(rows[0]!.title).toBe("Top 10");
  });
});

describe("isSameItemSet", () => {
  it("accepts any permutation of the same items", () => {
    expect(isSameItemSet(["x", "y", "z"], ["z", "x", "y"])).toBe(true);
  });

  it("rejects missing, extra, unknown or repeated items", () => {
    expect(isSameItemSet(["x", "y"], ["x"])).toBe(false);
    expect(isSameItemSet(["x", "y"], ["x", "y", "z"])).toBe(false);
    expect(isSameItemSet(["x", "y"], ["x", "q"])).toBe(false);
    expect(isSameItemSet(["x", "y"], ["x", "x"])).toBe(false);
  });
});

describe("describeItemCounts", () => {
  it("names counts per media type, largest first", () => {
    expect(describeItemCounts([{ mediaType: "movie", total: 10 }])).toBe("10 film");
    expect(
      describeItemCounts([
        { mediaType: "movie", total: 2 },
        { mediaType: "book", total: 3 },
      ]),
    ).toBe("3 kitap · 2 film");
    expect(
      describeItemCounts([
        { mediaType: "song", total: 12 },
        { mediaType: "album", total: 3 },
      ]),
    ).toBe("12 şarkı · 3 albüm");
  });

  it("merges unknown types and falls back to a plain count", () => {
    expect(
      describeItemCounts([
        { mediaType: "comic", total: 1 },
        { mediaType: "other", total: 2 },
      ]),
    ).toBe("3 öge");
    expect(
      describeItemCounts([
        { mediaType: "movie", total: 1 },
        { mediaType: "book", total: 1 },
        { mediaType: "tv", total: 1 },
        { mediaType: "game", total: 1 },
      ]),
    ).toBe("4 öge");
    expect(describeItemCounts([])).toBe("Henüz boş");
  });
});

describe("addTargetsOf", () => {
  const rows = [
    { id: "a", title: "İzlenecekler", archived: false, itemId: null },
    { id: "b", title: "2019 Top 10", archived: true, itemId: "x" },
    { id: "c", title: "Favoriler", archived: false, itemId: "y" },
    { id: "d", title: "Eski", archived: true, itemId: null },
  ];

  it("offers the lists outside the archive in their order, with the item's row where it is already", () => {
    expect(addTargetsOf(rows).lists).toEqual([
      { id: "a", title: "İzlenecekler", itemId: null },
      { id: "c", title: "Favoriler", itemId: "y" },
    ]);
  });

  it("only counts the archived ones", () => {
    expect(addTargetsOf(rows).archived).toBe(2);
    expect(addTargetsOf([])).toEqual({ lists: [], archived: 0 });
  });
});

describe("noTargetsNote", () => {
  it("needs no link when there is no list at all (the menu's own field makes one)", () => {
    expect(noTargetsNote(0, false)).toEqual({ text: "Henüz listen yok.", link: null });
    expect(noTargetsNote(0, true)).toEqual({ text: "Başka listen yok.", link: null });
  });

  it("points at the archive when the lists are there", () => {
    expect(noTargetsNote(3, false)).toEqual({ text: "Arşiv dışında listen yok.", link: "Listelerim" });
    expect(noTargetsNote(1, true)).toEqual({ text: "Arşiv dışında başka listen yok.", link: "Listelerim" });
  });
});

describe("addedToListNotice", () => {
  it("names the item and the list", () => {
    expect(addedToListNotice("Dune", "İzlenecekler")).toBe("“Dune”, “İzlenecekler” listesine eklendi.");
  });
});

describe("holdingNote", () => {
  it("says nothing when no list holds the item", () => {
    expect(holdingNote([])).toBeNull();
  });

  it("names up to three lists", () => {
    expect(holdingNote(["İzlenecekler"])).toBe("“İzlenecekler” listende");
    expect(holdingNote(["İzlenecekler", "2026 Top 10"])).toBe("“İzlenecekler” ve “2026 Top 10” listelerinde");
    expect(holdingNote(["A", "B", "C"])).toBe("“A”, “B” ve “C” listelerinde");
  });

  it("counts the rest beyond two", () => {
    expect(holdingNote(["A", "B", "C", "D"])).toBe("“A”, “B” ve 2 başka listende");
  });
});

describe("newListNotice", () => {
  it("says the list is new", () => {
    expect(newListNotice("Dune", "Bakılacaklar")).toBe("“Dune”, yeni “Bakılacaklar” listesine eklendi.");
  });
});
