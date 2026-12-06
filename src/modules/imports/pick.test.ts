import { describe, expect, it } from "vitest";
import type { FoundTitle } from "@/modules/media/providers/types";
import { pickBook, pickFilm } from "./pick";

const found = (externalId: string, title: string, year: number | null, extra: Partial<FoundTitle> = {}): FoundTitle => ({
  externalId,
  title,
  originalTitle: null,
  year,
  creators: [],
  imageUrl: null,
  ...extra,
});

describe("pickFilm", () => {
  it("takes the one film with the same name and year", () => {
    const picked = pickFilm([found("movie:1", "Stalker", 2022), found("movie:2", "Stalker", 1979)], "stalker", 1979);
    expect(picked.status).toBe("matched");
    expect(picked.choice?.externalId).toBe("movie:2");
  });

  it("matches the original name too, and a year one off when it is the only one", () => {
    expect(pickFilm([found("movie:3", "Mirror", 1975, { originalTitle: "Zerkalo" })], "Zerkalo", 1975).choice?.externalId).toBe("movie:3");
    expect(pickFilm([found("movie:4", "Amélie", 2001)], "Amelie", 2002).status).toBe("matched");
  });

  it("asks when two have the same name and year, or none has the name", () => {
    const twins = pickFilm([found("movie:5", "Crash", 2004), found("movie:6", "Crash", 2004), found("movie:7", "Other", 2004)], "Crash", 2004);
    expect(twins.status).toBe("uncertain");
    expect(twins.candidates.map((candidate) => candidate.externalId)).toEqual(["movie:5", "movie:6", "movie:7"]);
    expect(pickFilm([found("movie:8", "Something Else", 1990)], "Stalker", 1979).status).toBe("uncertain");
    expect(pickFilm([], "Stalker", 1979).status).toBe("missing");
  });
});

describe("pickBook", () => {
  it("takes the first edition with the same name (before a subtitle) and a shared author", () => {
    const picked = pickBook(
      [found("a", "Dune", 1965, { creators: ["Someone Else"] }), found("b", "Dune: Çöl Gezegeni", 2019, { creators: ["Frank Herbert"] })],
      "Dune",
      ["Frank Herbert"],
    );
    expect(picked.choice?.externalId).toBe("b");
  });

  it("asks when no edition has the name", () => {
    expect(pickBook([found("c", "Children of Dune", 1976, { creators: ["Frank Herbert"] })], "Dune", ["Frank Herbert"]).status).toBe("uncertain");
  });
});
