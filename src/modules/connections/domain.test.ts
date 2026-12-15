import { describe, expect, it } from "vitest";
import { seenOf, type ImportTitle, type SourceWatch } from "@/modules/imports/domain";
import { changedOnly, holdBack, mergeTitles, syncNotice, watchedKey, withWatchedRows } from "./domain";

const watch = (key: string, day: string | null, rating: number | null = null): SourceWatch => ({ key, day, rating, rewatch: false, note: null });
const title = (key: string, watches: SourceWatch[], tmdb: number | null = null): ImportTitle => ({ key, mediaType: "movie", title: key, year: 2001, creators: [], isbns: [], watches, tmdb });

describe("titles of two reads", () => {
  it("are one title per key, each watch once (the later read wins)", () => {
    const merged = mergeTitles([title("film:a|2001", [watch("w1", "2026-12-01", 6)], 5)], [title("film:a|2001", [watch("w1", "2026-12-01", 8), watch("w2", "2026-12-02")]), title("film:b|2001", [watch("w3", "2026-12-03")])]);
    expect(merged.map((item) => item.key)).toEqual(["film:a|2001", "film:b|2001"]);
    expect(merged[0].watches).toEqual([watch("w1", "2026-12-01", 8), watch("w2", "2026-12-02")]);
    expect(merged[0].tmdb).toBe(5);
  });
});

describe("only what changed at the site", () => {
  const sameAsBefore = watch("w1", "2026-12-01", 8);
  const rerated = watch("w2", "2026-12-02", 6);
  const links = new Map([
    ["w1", seenOf(sameAsBefore)],
    ["w2", seenOf({ ...rerated, rating: 4 })],
  ]);

  it("leaves out a watch the site says the same of, and a title left with none", () => {
    expect(changedOnly([title("film:a|2001", [sameAsBefore, rerated, watch("w3", "2026-12-03")]), title("film:b|2001", [sameAsBefore])], links)).toEqual([
      title("film:a|2001", [rerated, watch("w3", "2026-12-03")]),
    ]);
  });

  it("keeps a watch whose link doesn't say what the site said (an older link)", () => {
    expect(changedOnly([title("film:a|2001", [sameAsBefore])], new Map([["w1", null]]))).toHaveLength(1);
  });
});

describe("a film an export brought as watched without a day", () => {
  it("joins its title again, with the rating the site had then", () => {
    const key = watchedKey("film:a|2001");
    const links = new Map([[key, { day: null, rating: 7, rewatch: false, note: "abc" }]]);
    const [withRow] = withWatchedRows([title("film:a|2001", [watch("w1", "2026-12-01")])], links);
    expect(withRow.watches).toEqual([watch("w1", "2026-12-01"), watch(key, null, 7)]);
    expect(withWatchedRows([title("film:b|2001", [watch("w2", "2026-12-01")])], links)[0].watches).toHaveLength(1);
  });
});

describe("a sync on its own", () => {
  it("holds back titles with a watch Claquette has other values for", () => {
    const a = title("film:a|2001", [watch("w1", "2026-12-01")]);
    const b = title("film:b|2001", [watch("w2", "2026-12-02"), watch("w3", "2026-12-03")]);
    expect(holdBack([a, b], new Set(["w3"]))).toEqual({ now: [a], held: [b] });
  });

  it("says what came, or nothing", () => {
    expect(syncNotice("letterboxd", { added: 0, updated: 0, finished: 0, pending: 0 })).toBeNull();
    expect(syncNotice("letterboxd", { added: 2, updated: 1, finished: 1, pending: 0 })).toBe(
      "Letterboxd'dan 2 kayıt günlüğüne geldi. 1 kayıt güncellendi. 1 öge ortak listelerinde de işaretlendi.",
    );
    expect(syncNotice("trakt", { added: 0, updated: 1, finished: 0, pending: 2 })).toBe(
      "Trakt'tan 1 kayıt güncellendi. 2 kayıt Claquette'tekinden farklı; Bağlantılar'da seni bekliyor.",
    );
  });
});
