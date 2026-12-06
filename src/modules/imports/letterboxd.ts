// A Letterboxd export (Settings → Data → Export your data): a ZIP of CSV files. What we read:
//   watched.csv   Date, Name, Year, Letterboxd URI              every film marked watched
//   ratings.csv   Date, Name, Year, Letterboxd URI, Rating      the film's current rating (0.5–5 stars)
//   diary.csv     …, Rating, Rewatch, Tags, Watched Date        each logged watch, on its day
//   reviews.csv   …, Rating, Rewatch, Review, Tags, Watched Date
//   watchlist.csv, likes/films.csv, lists/<name>.csv            lists (a list file starts with a preamble)
// Everything else (profile.csv with the e-mail address, comments, deleted/) is never read. Films are
// named by name and year in every file (the export has no TMDB id), so that is the key that joins them.
import { findTable, parseCsv, tableAt, type CsvTable } from "./csv";
import { cleanNote, filmKey, letterboxdRating, readDay, type ImportFile, type ImportList, type ImportTitle, type SourceWatch } from "./domain";

/** The files a Letterboxd export is read from; the browser unzips only these. */
export function isLetterboxdFile(path: string): boolean {
  const parts = path.toLowerCase().split("/").filter(Boolean);
  const name = parts.at(-1) ?? "";
  if (parts.includes("deleted") || parts.includes("orphaned") || !name.endsWith(".csv")) return false;
  const folder = parts.at(-2);
  if (folder === "lists") return true;
  if (folder === "likes") return name === "films.csv";
  return ["watched.csv", "ratings.csv", "diary.csv", "reviews.csv", "watchlist.csv"].includes(name);
}

/** Files by their place in the export: "diary.csv", "likes/films.csv", "lists/my-list.csv". */
function byPlace(files: ReadonlyMap<string, string>): Map<string, string> {
  const placed = new Map<string, string>();
  for (const [path, text] of files) {
    if (!isLetterboxdFile(path)) continue;
    const parts = path.toLowerCase().split("/").filter(Boolean);
    const folder = parts.at(-2);
    placed.set(folder === "lists" || folder === "likes" ? `${folder}/${parts.at(-1)}` : parts.at(-1)!, text);
  }
  return placed;
}

const yearOf = (value: string) => (/^\d{4}$/.test(value.trim()) ? Number(value.trim()) : null);

/** Whether files look like a Letterboxd export. */
export function looksLikeLetterboxd(files: ReadonlyMap<string, string>): boolean {
  const placed = byPlace(files);
  return ["watched.csv", "diary.csv", "ratings.csv", "watchlist.csv"].some((name) => placed.has(name));
}

export function readLetterboxd(files: ReadonlyMap<string, string>): ImportFile {
  const placed = byPlace(files);
  const table = (name: string): CsvTable["rows"] => {
    const text = placed.get(name);
    return text ? tableAt(parseCsv(text)).rows : [];
  };
  const titles = new Map<string, ImportTitle & { watched: boolean; rating: number | null; undatedNote: string | null }>();
  const titleOf = (name: string, year: number | null) => {
    const key = filmKey(name, year);
    let title = titles.get(key);
    if (!title) {
      title = { key, mediaType: "movie", title: name, year, creators: [], isbns: [], watches: [], watched: false, rating: null, undatedNote: null };
      titles.set(key, title);
    }
    return title;
  };
  const named = (row: CsvTable["rows"][number]) => {
    const name = row.get("Name", "Title");
    return name ? titleOf(name, yearOf(row.get("Year"))) : null;
  };

  for (const row of table("watched.csv")) {
    const title = named(row);
    if (title) title.watched = true;
  }
  for (const row of table("ratings.csv")) {
    const title = named(row);
    if (!title) continue;
    title.watched = true;
    title.rating = letterboxdRating(row.get("Rating"));
  }

  // Each logged watch; its URI names the diary entry (a review of it carries the same one).
  const byUri = new Map<string, SourceWatch>();
  const byDay = new Map<string, SourceWatch>();
  for (const row of table("diary.csv")) {
    const title = named(row);
    if (!title) continue;
    const day = readDay(row.get("Watched Date")) ?? readDay(row.get("Date"));
    const uri = row.get("Letterboxd URI");
    const watch: SourceWatch = {
      key: `letterboxd:diary:${uri || `${title.key}@${day}#${title.watches.length}`}`,
      day,
      rating: letterboxdRating(row.get("Rating")),
      rewatch: /^(yes|true|1)$/i.test(row.get("Rewatch")),
      note: null,
    };
    title.watches.push(watch);
    if (uri) byUri.set(uri, watch);
    if (day) byDay.set(`${title.key}@${day}`, watch);
  }
  for (const row of table("reviews.csv")) {
    const title = named(row);
    const note = cleanNote(row.get("Review"));
    if (!title || !note) continue;
    const day = readDay(row.get("Watched Date"));
    const watch = byUri.get(row.get("Letterboxd URI")) ?? (day ? byDay.get(`${title.key}@${day}`) : undefined);
    if (watch) watch.note = note;
    else if (day) {
      title.watches.push({
        key: `letterboxd:review:${row.get("Letterboxd URI") || `${title.key}@${day}`}`,
        day,
        rating: letterboxdRating(row.get("Rating")),
        rewatch: /^(yes|true|1)$/i.test(row.get("Rewatch")),
        note,
      });
    } else title.undatedNote = note;
    title.watched = true;
  }

  // A watched film also carries its rating (and a review without a day): a row of its own when
  // nothing else of it is in the diary, else they go to its latest row (see planTitle).
  for (const title of titles.values()) {
    if (title.watched || title.undatedNote) {
      title.watches.push({ key: `letterboxd:watched:${title.key}`, day: null, rating: title.rating, rewatch: false, note: title.undatedNote });
    }
  }

  const lists: ImportList[] = [];
  const simpleList = (name: string, key: string, listTitle: string, suggested: boolean) => {
    const rows = table(name);
    const items = rows.flatMap((row) => {
      const title = named(row);
      return title ? [{ titleKey: title.key, note: null }] : [];
    });
    if (items.length > 0) lists.push({ key, title: listTitle, description: null, items, suggested });
  };
  simpleList("watchlist.csv", "letterboxd:watchlist", "İzleme listem (Letterboxd)", true);
  simpleList("likes/films.csv", "letterboxd:likes", "Beğendiğim filmler (Letterboxd)", false);
  for (const [place, text] of placed) {
    if (!place.startsWith("lists/")) continue;
    const list = readList(place.slice("lists/".length), parseCsv(text), titleOf);
    if (list) lists.push(list);
  }

  return {
    source: "letterboxd",
    titles: [...titles.values()].map(({ key, mediaType, title, year, creators, isbns, watches }) => ({ key, mediaType, title, year, creators, isbns, watches })),
    lists,
  };
}

/**
 * A list file: a preamble ("Letterboxd list export v7"), the list's own row (Date, Name, Tags, URL,
 * Description), an empty line, then its films (Position, Name, Year, URL, Description).
 */
function readList(
  fileName: string,
  rows: string[][],
  titleOf: (name: string, year: number | null) => ImportTitle,
): ImportList | null {
  const films = findTable(rows, "Position") ?? findTable(rows, "Year");
  if (!films) return null;
  const metaAt = rows.findIndex((row) => row.some((cell) => cell.trim().toLowerCase() === "url") && !row.some((cell) => cell.trim().toLowerCase() === "position"));
  const meta = metaAt >= 0 ? tableAt(rows, metaAt).rows[0] : undefined;
  const fallback = fileName.replace(/\.csv$/i, "").replace(/[-_]+/g, " ").trim();
  const items = films.rows.flatMap((row) => {
    const name = row.get("Name", "Title");
    if (!name) return [];
    return [{ titleKey: titleOf(name, yearOf(row.get("Year"))).key, note: cleanNote(row.get("Description")) }];
  });
  if (items.length === 0) return null;
  const url = meta?.get("URL");
  return {
    key: `letterboxd:list:${url || fileName}`,
    title: meta?.get("Name") || fallback || "Letterboxd listesi",
    description: meta ? cleanNote(meta.get("Description")) : null,
    items,
    suggested: false,
  };
}
