// A Letterboxd member's public RSS feed (letterboxd.com/<user>/rss/), as pure rules. Letterboxd offers no
// API to personal projects; the feed is public and holds the member's latest diary entries (about 50) with
// the day watched, rating, rewatch flag, TMDB id and review. Lists in the feed are left out. What it lacks
// (films marked watched without a diary entry, lists, likes, the older history) comes with the export file.
import { toDayValue } from "@/lib/short-date";
import { cleanNote, decodeEntities, filmKey, letterboxdRating, readDay, type ImportTitle } from "@/modules/imports/domain";

/** A diary entry from the feed. `id` is Letterboxd's number for it (the same once a review is added). */
export type FeedEntry = {
  id: string;
  title: string;
  year: number | null;
  tmdb: number | null;
  day: string;
  rating: number | null;
  rewatch: boolean;
  note: string | null;
  /** When it was logged on Letterboxd: a connection takes what was logged after it was made. */
  publishedAt: Date | null;
};

/** A Letterboxd username as the site allows it. */
export const LETTERBOXD_USERNAME = /^[A-Za-z0-9_]{2,15}$/;

/** A username as typed ("@name", "letterboxd.com/name/"), or null when it can't be one. */
export function readUsername(value: string): string | null {
  const name = value
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?letterboxd\.com\//i, "")
    .replace(/^@/, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
  return LETTERBOXD_USERNAME.test(name) ? name : null;
}

/** An element's text, CDATA or escaped. */
function textOf(item: string, tag: string): string | null {
  const match = item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  if (!match) return null;
  const raw = match[1].trim();
  const cdata = raw.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return cdata ? cdata[1] : decodeEntities(raw);
}

/** A review's text: the poster and Letterboxd's own line about spoilers left out. A watch without a review has none. */
function reviewOf(description: string | null, kind: "review" | "watch"): string | null {
  if (!description || kind === "watch") return null;
  const html = description.replace(/<p>\s*<img[^>]*>\s*<\/p>/gi, "").replace(/<p>\s*<em>\s*This review may contain spoilers\.\s*<\/em>\s*<\/p>/gi, "");
  return cleanNote(html);
}

/** The feed's diary entries, newest first as the feed has them. Anything else (lists) is left out. */
export function readLetterboxdFeed(xml: string): FeedEntry[] {
  const entries: FeedEntry[] = [];
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const guid = textOf(item, "guid")?.match(/^letterboxd-(review|watch)-(\d+)$/);
    const day = readDay(textOf(item, "letterboxd:watchedDate") ?? "");
    const title = textOf(item, "letterboxd:filmTitle");
    if (!guid || !day || !title) continue;
    const year = Number(textOf(item, "letterboxd:filmYear"));
    const tmdb = Number(textOf(item, "tmdb:movieId"));
    const published = new Date(textOf(item, "pubDate") ?? "");
    entries.push({
      id: guid[2],
      title,
      year: Number.isInteger(year) && year > 1800 ? year : null,
      tmdb: Number.isInteger(tmdb) && tmdb > 0 ? tmdb : null,
      day,
      rating: letterboxdRating(textOf(item, "letterboxd:memberRating") ?? ""),
      rewatch: textOf(item, "letterboxd:rewatch") === "Yes",
      note: reviewOf(textOf(item, "description"), guid[1] as "review" | "watch"),
      publishedAt: Number.isNaN(published.getTime()) ? null : published,
    });
  }
  return entries;
}

/**
 * The entries logged since `since`, as titles to import: one per film, by the key the export file uses (a
 * film matched there needs no search), each entry a watch of its own (`letterboxd:rss:<id>`). An entry
 * without the moment it was logged counts when it was watched on that day or later.
 */
export function feedTitles(entries: readonly FeedEntry[], since: Date): ImportTitle[] {
  const sinceDay = toDayValue(since);
  const titles = new Map<string, ImportTitle>();
  for (const entry of entries) {
    const recent = entry.publishedAt ? entry.publishedAt >= since : entry.day >= sinceDay;
    if (!recent) continue;
    const key = filmKey(entry.title, entry.year);
    let title = titles.get(key);
    if (!title) {
      title = { key, mediaType: "movie", title: entry.title, year: entry.year, creators: [], isbns: [], watches: [], tmdb: entry.tmdb };
      titles.set(key, title);
    }
    title.tmdb ??= entry.tmdb;
    title.watches.push({ key: `letterboxd:rss:${entry.id}`, day: entry.day, rating: entry.rating, rewatch: entry.rewatch, note: entry.note });
  }
  return [...titles.values()];
}
