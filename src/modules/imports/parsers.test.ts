import { describe, expect, it } from "vitest";
import { filmKey } from "./domain";
import { bookTitle, looksLikeGoodreads, readGoodreads, readIsbn } from "./goodreads";
import { isLetterboxdFile, looksLikeLetterboxd, readLetterboxd } from "./letterboxd";

const ROOT = "letterboxd-kaan-2026-12-06-10-00-utc/";

const letterboxd = new Map([
  [`${ROOT}watched.csv`, "Date,Name,Year,Letterboxd URI\n2020-01-01,Stalker,1979,https://boxd.it/a1\n2020-01-01,Ayna,1975,https://boxd.it/a2\n"],
  [`${ROOT}ratings.csv`, "Date,Name,Year,Letterboxd URI,Rating\n2020-01-01,Stalker,1979,https://boxd.it/a1,4.5\n2020-01-01,Ayna,1975,https://boxd.it/a2,4\n"],
  [
    `${ROOT}diary.csv`,
    "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-03-02,Stalker,1979,https://boxd.it/e1,4,,,2024-03-01\n2025-05-05,Stalker,1979,https://boxd.it/e2,5,Yes,,2025-05-04\n",
  ],
  [
    `${ROOT}reviews.csv`,
    'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2025-05-05,Stalker,1979,https://boxd.it/e2,5,Yes,"Oda.<br/>İkinci kez.",,2025-05-04\n2020-02-02,Ayna,1975,https://boxd.it/r9,4,,Anılar,,\n',
  ],
  [`${ROOT}watchlist.csv`, "Date,Name,Year,Letterboxd URI\n2026-01-01,Solaris,1972,https://boxd.it/w1\n"],
  [`${ROOT}likes/films.csv`, "Date,Name,Year,Letterboxd URI\n2026-01-01,Ayna,1975,https://boxd.it/a2\n"],
  [
    `${ROOT}lists/tarkovski.csv`,
    "Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2026-01-01,Tarkovski,,https://letterboxd.com/kaan/list/tarkovski/,Hepsi\n\nPosition,Name,Year,URL,Description\n1,Stalker,1979,https://boxd.it/a1,En sevdiğim\n2,Solaris,1972,https://boxd.it/w1,\n",
  ],
  [`${ROOT}profile.csv`, "Date Joined,Username,Email\n2020-01-01,kaan,secret@example.com\n"],
  [`${ROOT}deleted/diary.csv`, "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-01-01,Silinen,2000,https://boxd.it/x,,,,2024-01-01\n"],
]);

describe("readLetterboxd", () => {
  it("reads only the files it needs (never profile.csv or deleted/)", () => {
    expect(isLetterboxdFile(`${ROOT}diary.csv`)).toBe(true);
    expect(isLetterboxdFile(`${ROOT}lists/a.csv`)).toBe(true);
    expect(isLetterboxdFile(`${ROOT}profile.csv`)).toBe(false);
    expect(isLetterboxdFile(`${ROOT}deleted/diary.csv`)).toBe(false);
    expect(looksLikeLetterboxd(letterboxd)).toBe(true);
  });

  it("joins the files by film: diary watches with their reviews, and the film's rating on its watched mark", () => {
    const file = readLetterboxd(letterboxd);
    const stalker = file.titles.find((title) => title.key === filmKey("Stalker", 1979))!;
    expect(stalker.watches).toEqual([
      { key: "letterboxd:diary:https://boxd.it/e1", day: "2024-03-01", rating: 8, rewatch: false, note: null },
      { key: "letterboxd:diary:https://boxd.it/e2", day: "2025-05-04", rating: 10, rewatch: true, note: "Oda.\nİkinci kez." },
      { key: `letterboxd:watched:${filmKey("Stalker", 1979)}`, day: null, rating: 9, rewatch: false, note: null },
    ]);
    const ayna = file.titles.find((title) => title.key === filmKey("Ayna", 1975))!;
    expect(ayna.watches).toEqual([{ key: `letterboxd:watched:${filmKey("Ayna", 1975)}`, day: null, rating: 8, rewatch: false, note: "Anılar" }]);
    expect(file.titles.some((title) => title.title === "Silinen")).toBe(false);
  });

  it("reads the watchlist, likes and lists; a film only on a list has no watches", () => {
    const file = readLetterboxd(letterboxd);
    expect(file.lists.map((list) => [list.key, list.title, list.items.length, list.suggested])).toEqual([
      ["letterboxd:watchlist", "İzleme listem (Letterboxd)", 1, true],
      ["letterboxd:likes", "Beğendiğim filmler (Letterboxd)", 1, false],
      ["letterboxd:list:https://letterboxd.com/kaan/list/tarkovski/", "Tarkovski", 2, false],
    ]);
    const tarkovski = file.lists[2];
    expect(tarkovski.description).toBe("Hepsi");
    expect(tarkovski.items[0]).toEqual({ titleKey: filmKey("Stalker", 1979), note: "En sevdiğim" });
    expect(file.titles.find((title) => title.title === "Solaris")?.watches).toEqual([]);
  });
});

const GOODREADS = [
  "Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies",
  '5907,"The Hobbit (Middle-earth Universe, #0)",J.R.R. Tolkien,"Tolkien, J.R.R.",,"=""0618260307""","=""9780618260300""",5,4.28,Houghton,Paperback,366,2002,1937,2024/08/01,2020/01/01,favorites,favorites (#1),read,Harika<br/>kitap,,gizli not,2,0',
  '1,Usta ile Margarita,Mikhail Bulgakov,"Bulgakov, Mikhail",,"=""""","=""""",0,4.3,,,,,1967,,2021/01/01,,,read,,,,1,0',
  '2,Dune,Frank Herbert,"Herbert, Frank",,,,0,4.2,,,,,1965,,2022/01/01,"to-read, sci-fi","to-read (#3)",to-read,,,,0,0',
].join("\n");

describe("readGoodreads", () => {
  it("recognises the export and cleans ISBNs and series titles", () => {
    expect(looksLikeGoodreads(GOODREADS)).toBe(true);
    expect(looksLikeGoodreads("Date,Name,Year")).toBe(false);
    expect(readIsbn('="9780618260300"')).toBe("9780618260300");
    expect(readIsbn('=""')).toBeNull();
    expect(bookTitle("The Hobbit (Middle-earth Universe, #0)")).toBe("The Hobbit");
    expect(bookTitle("Kürk Mantolu Madonna (Türkçe)")).toBe("Kürk Mantolu Madonna (Türkçe)");
  });

  it("turns read books into watches (the last reading's day, keyed by its number; a reread when read before) and shelves into lists", () => {
    const file = readGoodreads(GOODREADS);
    expect(file.titles.map((title) => [title.key, title.title, title.year, title.isbns])).toEqual([
      ["book:5907", "The Hobbit", 1937, ["9780618260300", "0618260307"]],
      ["book:1", "Usta ile Margarita", 1967, []],
      ["book:2", "Dune", 1965, []],
    ]);
    expect(file.titles[0].watches).toEqual([{ key: "goodreads:read:5907:2", day: "2024-08-01", rating: 10, rewatch: true, note: "Harika\nkitap" }]);
    expect(file.titles[1].watches).toEqual([{ key: "goodreads:read:1:1", day: null, rating: null, rewatch: false, note: null }]);
    expect(file.titles[2].watches).toEqual([]);
    expect(file.lists.map((list) => [list.key, list.title, list.items.map((item) => item.titleKey), list.suggested])).toEqual([
      ["goodreads:shelf:favorites", "favorites (Goodreads)", ["book:5907"], false],
      ["goodreads:shelf:to-read", "Okumak istediklerim (Goodreads)", ["book:2"], true],
      ["goodreads:shelf:sci-fi", "sci-fi (Goodreads)", ["book:2"], false],
    ]);
  });
});
