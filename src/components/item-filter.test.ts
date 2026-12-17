import { describe, expect, it } from "vitest";
import { foldForSearch, searchText, searchWords } from "@/lib/search-text";
import { lookingFor, matchesFilter, type ItemFilter } from "./item-filter";

const filter = (type: string | null, query = "") => ({ type, words: searchWords(query) });

describe("matchesFilter", () => {
  const film = { type: "movie", text: searchText(["Stalker", "Andrei Tarkovsky"]) };
  const mixedList = { types: ["tv", "movie"], text: searchText(["İzlediklerim"]) };
  const emptyList = { types: [], text: searchText(["Gizli taslak"]) };

  it("lets everything through while nothing is filtered", () => {
    expect(matchesFilter(null, film)).toBe(true);
    expect(matchesFilter(filter(null), emptyList)).toBe(true);
  });

  it("keeps an item of the chosen type", () => {
    expect(matchesFilter(filter("movie"), film)).toBe(true);
    expect(matchesFilter(filter("book"), film)).toBe(false);
  });

  it("keeps a card that holds the chosen type among others, and drops an empty one", () => {
    expect(matchesFilter(filter("movie"), mixedList)).toBe(true);
    expect(matchesFilter(filter("tv"), mixedList)).toBe(true);
    expect(matchesFilter(filter("book"), mixedList)).toBe(false);
    expect(matchesFilter(filter("movie"), emptyList)).toBe(false);
  });

  it("asks for the type and every word together", () => {
    expect(matchesFilter(filter("movie", "izlediklerim"), mixedList)).toBe(true);
    expect(matchesFilter(filter("book", "izlediklerim"), mixedList)).toBe(false);
    expect(matchesFilter(filter(null, "taslak"), emptyList)).toBe(true);
  });
});

describe("matchesFilter on dated, rated rows", () => {
  const row = (day: string | null, rating: number | null, people: string[]) => ({
    type: "movie",
    text: searchText(["Stalker"]),
    day,
    rating,
    people: people.map(foldForSearch),
  });
  const stalker = row("2026-03-12", 10, ["Andrei Tarkovsky"]);
  const undated = row(null, null, ["Agnès Varda", "Jacques Demy"]);
  const facets = (more: Partial<ItemFilter>): ItemFilter => ({ type: null, words: [], ...more });

  it("keeps a year, a month of it, or the rows without a day", () => {
    expect(matchesFilter(facets({ day: { year: "2026", month: null } }), stalker)).toBe(true);
    expect(matchesFilter(facets({ day: { year: "2026", month: "03" } }), stalker)).toBe(true);
    expect(matchesFilter(facets({ day: { year: "2026", month: "04" } }), stalker)).toBe(false);
    expect(matchesFilter(facets({ day: { year: "2025", month: null } }), stalker)).toBe(false);
    expect(matchesFilter(facets({ day: "undated" }), undated)).toBe(true);
    expect(matchesFilter(facets({ day: "undated" }), stalker)).toBe(false);
  });

  it("keeps one rating, any rating or none", () => {
    expect(matchesFilter(facets({ rating: 10 }), stalker)).toBe(true);
    expect(matchesFilter(facets({ rating: 9 }), stalker)).toBe(false);
    expect(matchesFilter(facets({ rating: "rated" }), stalker)).toBe(true);
    expect(matchesFilter(facets({ rating: "rated" }), undated)).toBe(false);
    expect(matchesFilter(facets({ rating: "unrated" }), undated)).toBe(true);
  });

  it("keeps a row when one of its people holds every word typed", () => {
    expect(matchesFilter(facets({ person: searchWords("tarkovski") }), stalker)).toBe(false);
    expect(matchesFilter(facets({ person: searchWords("tarkov") }), stalker)).toBe(true);
    expect(matchesFilter(facets({ person: searchWords("agnes") }), undated)).toBe(true);
    // Words of two different people don't make one.
    expect(matchesFilter(facets({ person: searchWords("agnes demy") }), undated)).toBe(false);
  });

  it("drops what doesn't say its day, rating or people", () => {
    const list = { types: ["movie"], text: searchText(["İzlediklerim"]) };
    expect(matchesFilter(facets({ day: { year: "2026", month: null } }), list)).toBe(false);
    expect(matchesFilter(facets({ rating: "unrated" }), list)).toBe(false);
    expect(matchesFilter(facets({ person: ["x"] }), list)).toBe(false);
  });

  it("opens folds for a search or a filter, not for a type alone", () => {
    expect(lookingFor(facets({ type: "movie" }))).toBe("");
    expect(lookingFor(facets({ rating: 10 }))).not.toBe("");
    expect(lookingFor(facets({ words: ["dune"] }))).not.toBe(lookingFor(facets({ words: ["dun"] })));
  });
});
