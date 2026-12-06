import { describe, expect, it } from "vitest";
import {
  countryName,
  countryOptions,
  countrySourceNote,
  isWatchable,
  isWatchCountry,
  noOffersNote,
  readWatchProviders,
  resolveCountry,
  WATCH_COUNTRIES,
} from "./domain";

describe("countries", () => {
  it("knows the countries JustWatch covers", () => {
    expect(isWatchCountry("TR")).toBe(true);
    expect(isWatchCountry("DE")).toBe(true);
    expect(isWatchCountry("tr")).toBe(false);
    expect(isWatchCountry("CN")).toBe(false);
    expect(isWatchCountry(null)).toBe(false);
    expect(new Set(WATCH_COUNTRIES).size).toBe(WATCH_COUNTRIES.length);
  });

  it("names them in Turkish, sorted for a picker", () => {
    expect(countryName("DE")).toBe("Almanya");
    expect(countryName("TR")).toBe("Türkiye");
    const options = countryOptions();
    expect(options).toHaveLength(WATCH_COUNTRIES.length);
    expect(options.find((option) => option.code === "TR")?.name).toBe("Türkiye");
    const names = options.map((option) => option.name);
    expect([...names].sort((a, b) => a.localeCompare(b, "tr"))).toEqual(names);
  });
});

describe("resolveCountry", () => {
  it("takes the saved country first", () => {
    expect(resolveCountry("DE", "TR")).toEqual({ code: "DE", source: "saved" });
  });

  it("guesses from the connection when nothing is saved", () => {
    expect(resolveCountry(null, "nl")).toEqual({ code: "NL", source: "guessed" });
  });

  it("falls back to Türkiye for an unknown or uncovered country", () => {
    expect(resolveCountry(null, null)).toEqual({ code: "TR", source: "default" });
    expect(resolveCountry(null, "CN")).toEqual({ code: "TR", source: "default" });
    expect(resolveCountry("XX", "")).toEqual({ code: "TR", source: "default" });
  });

  it("says where the choice came from", () => {
    expect(countrySourceNote("saved")).toBeNull();
    expect(countrySourceNote("guessed")).toBe("bağlantına göre");
    expect(countrySourceNote("default")).toBe("varsayılan");
  });
});

describe("isWatchable", () => {
  it("is for films and series from TMDB", () => {
    expect(isWatchable({ source: "tmdb", mediaType: "movie", externalId: "movie:1398" })).toBe(true);
    expect(isWatchable({ source: "tmdb", mediaType: "tv", externalId: "tv:1396:s2" })).toBe(true);
    expect(isWatchable({ source: "manual", mediaType: "movie", externalId: null })).toBe(false);
    expect(isWatchable({ source: "google_books", mediaType: "book", externalId: "abc" })).toBe(false);
  });
});

describe("readWatchProviders", () => {
  const body = {
    id: 1396,
    results: {
      TR: {
        link: "https://www.themoviedb.org/tv/1396-breaking-bad/watch?locale=TR",
        buy: [{ logo_path: "/amazon.png", provider_id: 10, provider_name: "Amazon Video", display_priority: 36 }],
        flatrate: [
          { logo_path: "/mubi.png", provider_id: 11, provider_name: "MUBI", display_priority: 5 },
          { logo_path: "/netflix.png", provider_id: 8, provider_name: "Netflix", display_priority: 0 },
          { logo_path: "/netflix.png", provider_id: 8, provider_name: "Netflix", display_priority: 0 },
          { provider_id: 99, provider_name: "Logosuz" },
          { provider_id: "x", provider_name: "Bozuk" },
        ],
      },
      DE: { link: "https://www.themoviedb.org/x", rent: [] },
    },
  };

  it("reads one country's offers by kind, in JustWatch's order", () => {
    expect(readWatchProviders(body, "TR")).toEqual({
      link: "https://www.themoviedb.org/tv/1396-breaking-bad/watch?locale=TR",
      groups: [
        {
          kind: "flatrate",
          label: "Abonelikle",
          offers: [
            { id: 8, name: "Netflix", logoUrl: "https://image.tmdb.org/t/p/w92/netflix.png" },
            { id: 11, name: "MUBI", logoUrl: "https://image.tmdb.org/t/p/w92/mubi.png" },
            { id: 99, name: "Logosuz", logoUrl: null },
          ],
        },
        { kind: "buy", label: "Satın al", offers: [{ id: 10, name: "Amazon Video", logoUrl: "https://image.tmdb.org/t/p/w92/amazon.png" }] },
      ],
    });
  });

  it("is null for a country with nothing in it", () => {
    expect(readWatchProviders(body, "DE")).toBeNull();
    expect(readWatchProviders(body, "US")).toBeNull();
    expect(readWatchProviders(null, "TR")).toBeNull();
    expect(readWatchProviders({ results: [] }, "TR")).toBeNull();
  });

  it("keeps only a safe link", () => {
    const odd = { results: { TR: { link: "javascript:alert(1)", flatrate: [{ provider_id: 8, provider_name: "Netflix" }] } } };
    expect(readWatchProviders(odd, "TR")?.link).toBeNull();
  });

  it("says when nothing is known", () => {
    expect(noOffersNote("DE")).toBe("Almanya için izlenebileceği bir yer bilinmiyor.");
  });
});
