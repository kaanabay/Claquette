// A Goodreads export (My Books → Import and export → Export Library): goodreads_library_export.csv, a
// row per book: Book Id, Title, Author, Additional Authors, ISBN, ISBN13, My Rating, Year Published,
// Original Publication Year, Date Read, Bookshelves, Exclusive Shelf, My Review, Read Count… ISBNs come
// as ="0141439602", days as 2023/05/14, ratings 0–5 (0 = not rated). Only the last reading has a day.
// Private Notes are never read.
import { parseCsv, tableAt } from "./csv";
import { bookKey, cleanNote, goodreadsRating, readDay, type ImportFile, type ImportList, type ImportTitle } from "./domain";

/** Whether a CSV file is a Goodreads library export. */
export function looksLikeGoodreads(text: string): boolean {
  const header = text.slice(0, 2000).split(/\r?\n/, 1)[0]?.toLowerCase() ?? "";
  return header.includes("book id") && header.includes("exclusive shelf");
}

/** ="0141439602" → "0141439602"; only a 10- or 13-character ISBN. */
export function readIsbn(value: string): string | null {
  const isbn = value.replace(/[^0-9Xx]/g, "").toUpperCase();
  return isbn.length === 10 || isbn.length === 13 ? isbn : null;
}

/** "The Hobbit (The Lord of the Rings, #0)" → "The Hobbit": the series goes, the title stays. */
export const bookTitle = (value: string) => value.replace(/\s*\([^()]*#\s*[\d.]+[^()]*\)\s*$/, "").trim() || value.trim();

const SHELVES: Record<string, { title: string; suggested: boolean }> = {
  "to-read": { title: "Okumak istediklerim (Goodreads)", suggested: true },
  "currently-reading": { title: "Şu an okuduklarım (Goodreads)", suggested: true },
};

export function readGoodreads(text: string): ImportFile {
  const { rows } = tableAt(parseCsv(text));
  const titles: ImportTitle[] = [];
  const shelves = new Map<string, ImportList>();
  for (const row of rows) {
    const id = row.get("Book Id");
    const name = row.get("Title");
    if (!id || !name) continue;
    const key = bookKey(id);
    const year = Number(row.get("Original Publication Year")) || Number(row.get("Year Published")) || null;
    const creators = [row.get("Author"), ...row.get("Additional Authors").split(",")].map((author) => author.trim()).filter(Boolean);
    const isbns = [readIsbn(row.get("ISBN13")), readIsbn(row.get("ISBN"))].filter((isbn): isbn is string => isbn !== null);
    const exclusive = row.get("Exclusive Shelf").toLowerCase();
    const title: ImportTitle = { key, mediaType: "book", title: bookTitle(name), year, creators, isbns, watches: [] };
    if (exclusive === "read") {
      const day = readDay(row.get("Date Read"));
      // Keyed by the reading's number: a reread (Read Count up, a new Date Read) is a new row; the old one stays.
      title.watches.push({
        key: `goodreads:read:${id}:${Math.max(1, Number(row.get("Read Count")) || 1)}`,
        day,
        rating: goodreadsRating(row.get("My Rating")),
        // The day is the last reading's: with more readings before it, it is a reread.
        rewatch: day !== null && Number(row.get("Read Count")) > 1,
        note: cleanNote(row.get("My Review")),
      });
    }
    titles.push(title);

    const names = new Set([exclusive, ...row.get("Bookshelves").split(",").map((shelf) => shelf.trim().toLowerCase())]);
    for (const shelf of names) {
      if (!shelf || shelf === "read") continue;
      let list = shelves.get(shelf);
      if (!list) {
        const known = SHELVES[shelf];
        list = { key: `goodreads:shelf:${shelf}`, title: known?.title ?? `${shelf} (Goodreads)`, description: null, items: [], suggested: known?.suggested ?? false };
        shelves.set(shelf, list);
      }
      list.items.push({ titleKey: key, note: null });
    }
  }
  return { source: "goodreads", titles, lists: [...shelves.values()] };
}
