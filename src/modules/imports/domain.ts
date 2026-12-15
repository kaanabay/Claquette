// Importing history from Letterboxd and Goodreads, as pure rules: what an export says (titles, the
// times each was finished, lists), and how that merges with what the person already has in Claquette.
// The export is read in the browser (archive.ts); the server finds each title in the catalog (match.ts)
// and writes (service.ts). The shared lists are never touched: an import is the person's own history.
import { DIARY_NOTE_MAX, SAME_WATCH_DAYS } from "@/modules/diary/domain";
import { titleFold } from "@/modules/media/providers/matching";

export type ImportSource = "letterboxd" | "goodreads";

export const SOURCE_LABEL: Record<ImportSource, string> = { letterboxd: "Letterboxd", goodreads: "Goodreads" };

/** One time a title was finished on the other site; `day` null when the site has no date for it. */
export type SourceWatch = {
  /** The site's own name for this watch, kept on the diary row: the same file again finds it. */
  key: string;
  day: string | null;
  /** 1–10, as Claquette keeps ratings (five stars with halves). */
  rating: number | null;
  rewatch: boolean;
  note: string | null;
};

/** A title of the export (a film, a book) and every time it was finished. */
export type ImportTitle = {
  /** "film:the godfather|1972", "book:4671". */
  key: string;
  mediaType: "movie" | "book";
  title: string;
  year: number | null;
  /** A book's authors (a film's director isn't in a Letterboxd export). */
  creators: string[];
  isbns: string[];
  watches: SourceWatch[];
};

/** A list of the export (a watchlist, a Goodreads shelf), which can become a private personal list. */
export type ImportList = {
  /** "letterboxd:watchlist", "goodreads:shelf:to-read". */
  key: string;
  title: string;
  description: string | null;
  items: { titleKey: string; note: string | null }[];
  /** Offered ticked: the lists most people want along (a watchlist, "to-read"). */
  suggested: boolean;
};

export type ImportFile = { source: ImportSource; titles: ImportTitle[]; lists: ImportList[] };

/** A film by its name and year, the way every file of a Letterboxd export names it. */
export const filmKey = (name: string, year: number | null) => `film:${titleFold(name)}|${year ?? ""}`;

export const bookKey = (id: string) => `book:${id}`;

/** Letterboxd's stars ("4.5", half stars from 0.5) → 1–10; empty → null. */
export function letterboxdRating(value: string): number | null {
  const stars = Number(value.replace(",", "."));
  if (!value.trim() || !Number.isFinite(stars)) return null;
  const rating = Math.round(stars * 2);
  return rating >= 1 && rating <= 10 ? rating : null;
}

/** Goodreads' 1–5 stars → 2–10 (0 = not rated → null). */
export function goodreadsRating(value: string): number | null {
  const stars = Number(value);
  return Number.isInteger(stars) && stars >= 1 && stars <= 5 ? stars * 2 : null;
}

/** "2023-05-14" or "2023/05/14" (a real day) → "2023-05-14"; anything else → null. */
export function readDay(value: string): string | null {
  const match = value.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

/** A review as a diary note: HTML line breaks as new lines, tags out, at most DIARY_NOTE_MAX; empty → null. */
export function cleanNote(value: string): string | null {
  const text = value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#?\w+);/g, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? (name.startsWith("#") ? String.fromCodePoint(Number(name.slice(1))) : whole))
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return null;
  return text.length > DIARY_NOTE_MAX ? `${text.slice(0, DIARY_NOTE_MAX - 1).trimEnd()}…` : text;
}

/** A diary row the person already has for the title, as the merge reads it. */
export type ExistingRow = {
  id: string;
  day: string | null;
  rating: number | null;
  rewatch: boolean;
  note: string | null;
  importKey: string | null;
};

export type ChangedField = "day" | "rating" | "note" | "rewatch";

/** What changes on an existing row: the source's values win wherever it has one that differs. */
export type RowUpdate = {
  row: ExistingRow;
  set: { day?: string; rating?: number; note?: string; rewatch?: boolean; importKey?: string };
  fields: ChangedField[];
};

export type TitlePlan = { inserts: SourceWatch[]; updates: RowUpdate[] };

/** A Claquette row and a dated watch at most this many days apart are the same watch, logged on different days. */
export const PAIR_WINDOW_DAYS = SAME_WATCH_DAYS;

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/**
 * How a title's watches merge into the person's diary rows for it:
 * 1. A row the same file wrote before (same `importKey`) is that watch.
 * 2. A dated watch is a row the person logged in Claquette on the same day, else the nearest one within
 *    PAIR_WINDOW_DAYS: the same watch, logged on two sites. Others are new rows (watching again).
 * 3. A watch without a day ("watched", date unknown) is a new row only when the title has no other row;
 *    otherwise its rating and note go to the latest row, unless that row's own watch brought one.
 * On a pair the source wins: its day, rating, note and rewatch flag replace Claquette's wherever it has
 * one that differs; nothing the source doesn't know is cleared. Nothing is deleted.
 */
export function planTitle(watches: readonly SourceWatch[], existing: readonly ExistingRow[]): TitlePlan {
  const pairs = new Map<SourceWatch, ExistingRow>();
  const used = new Set<string>();
  const pair = (watch: SourceWatch, row: ExistingRow) => {
    pairs.set(watch, row);
    used.add(row.id);
  };

  for (const watch of watches) {
    const row = existing.find((candidate) => candidate.importKey === watch.key && !used.has(candidate.id));
    if (row) pair(watch, row);
  }
  // Only rows the person logged in Claquette pair by day; a row another import wrote is its own watch.
  const free = (row: ExistingRow) => !used.has(row.id) && row.importKey === null && row.day !== null;
  const dated = watches.filter((watch): watch is SourceWatch & { day: string } => watch.day !== null);
  for (const watch of dated) {
    if (pairs.has(watch)) continue;
    const row = existing.find((candidate) => free(candidate) && candidate.day === watch.day);
    if (row) pair(watch, row);
  }
  const near = dated
    .filter((watch) => !pairs.has(watch))
    .flatMap((watch) =>
      existing
        .filter(free)
        .map((row) => ({ watch, row, distance: Math.abs(dayNumber(watch.day) - dayNumber(row.day!)) }))
        .filter((candidate) => candidate.distance <= PAIR_WINDOW_DAYS),
    )
    .sort((a, b) => a.distance - b.distance);
  for (const { watch, row } of near) {
    if (!pairs.has(watch) && !used.has(row.id)) pair(watch, row);
  }

  const updates = new Map<string, RowUpdate>();
  const change = (row: ExistingRow, field: ChangedField, values: RowUpdate["set"]) => {
    const update = updates.get(row.id) ?? { row, set: {}, fields: [] };
    Object.assign(update.set, values);
    if (!update.fields.includes(field)) update.fields.push(field);
    updates.set(row.id, update);
  };
  for (const [watch, row] of pairs) {
    if (watch.day !== null && watch.day !== row.day) change(row, "day", { day: watch.day });
    if (watch.rating !== null && watch.rating !== row.rating) change(row, "rating", { rating: watch.rating });
    if (watch.note !== null && watch.note !== row.note) change(row, "note", { note: watch.note });
    if (watch.rewatch && !row.rewatch) change(row, "rewatch", { rewatch: true });
    if (row.importKey !== watch.key) {
      const update = updates.get(row.id) ?? { row, set: {}, fields: [] };
      update.set.importKey = watch.key;
      updates.set(row.id, update);
    }
  }

  const inserts: SourceWatch[] = dated.filter((watch) => !pairs.has(watch)).map((watch) => ({ ...watch }));
  const dayOf = (row: ExistingRow) => updates.get(row.id)?.set.day ?? row.day;
  for (const watch of watches.filter((candidate) => candidate.day === null && !pairs.has(candidate))) {
    if (existing.length === 0 && inserts.length === 0) {
      inserts.push({ ...watch });
      continue;
    }
    // The latest row once merged: an existing row (on its new day) or a new one.
    const latestInsert = inserts.filter((insert) => insert.day !== null).sort((a, b) => b.day!.localeCompare(a.day!))[0];
    const latestRow = [...existing].sort((a, b) => (dayOf(b) ?? "").localeCompare(dayOf(a) ?? ""))[0];
    const insertIsLater = latestInsert && (!latestRow || (dayOf(latestRow) ?? "") < latestInsert.day!);
    if (insertIsLater) {
      latestInsert.rating ??= watch.rating;
      latestInsert.note ??= watch.note;
      continue;
    }
    if (!latestRow) continue;
    const own = [...pairs].find(([, row]) => row.id === latestRow.id)?.[0];
    const rating = latestRow.rating;
    if (watch.rating !== null && own?.rating == null && watch.rating !== (updates.get(latestRow.id)?.set.rating ?? rating)) {
      change(latestRow, "rating", { rating: watch.rating });
    }
    if (watch.note !== null && own?.note == null && watch.note !== (updates.get(latestRow.id)?.set.note ?? latestRow.note)) {
      change(latestRow, "note", { note: watch.note });
    }
  }

  // A new row is a rewatch when the site says so, or when the title has a row on an earlier day.
  const days = [...existing.map(dayOf), ...inserts.map((insert) => insert.day)].filter((day): day is string => day !== null);
  for (const insert of inserts) {
    if (insert.day !== null && days.some((day) => day < insert.day!)) insert.rewatch = true;
  }
  return { inserts, updates: [...updates.values()] };
}

/** "2026-12-06" → "6.12.2026", for the preview of what changes. */
export const shortDay = (day: string | null) => (day ? `${Number(day.slice(8, 10))}.${Number(day.slice(5, 7))}.${day.slice(0, 4)}` : "tarihsiz");

/** "4,5" for a 1–10 rating shown as stars. */
export const stars = (rating: number) => (rating / 2).toLocaleString("tr-TR");

/** What a change does, as the preview says it: "puan 4 → 4,5 yıldız", "gün 12.11.2026 → 10.11.2026". */
export function describeUpdate(update: RowUpdate): string[] {
  return update.fields.map((field) => {
    if (field === "day") return `gün ${shortDay(update.row.day)} → ${shortDay(update.set.day ?? null)}`;
    if (field === "rating") return `puan ${update.row.rating ? stars(update.row.rating) : "yok"} → ${stars(update.set.rating!)} yıldız`;
    if (field === "note") return update.row.note ? "not değişiyor" : "not ekleniyor";
    return "“Yeniden” işareti ekleniyor";
  });
}

/** What a file brings, as the page counts it before anything is matched. */
export type FileSummary = {
  /** Titles with at least one watch (they go to the diary). */
  titles: number;
  /** Watches with a day (diary rows on their day). */
  dated: number;
  /** Titles finished with no day at all ("Tarihsiz"). */
  undated: number;
  ratings: number;
  notes: number;
};

export function summarize(file: ImportFile): FileSummary {
  const summary: FileSummary = { titles: 0, dated: 0, undated: 0, ratings: 0, notes: 0 };
  for (const title of file.titles) {
    if (title.watches.length === 0) continue;
    summary.titles += 1;
    const dated = title.watches.filter((watch) => watch.day !== null).length;
    summary.dated += dated;
    if (dated === 0) summary.undated += 1;
    if (title.watches.some((watch) => watch.rating !== null)) summary.ratings += 1;
    summary.notes += title.watches.filter((watch) => watch.note !== null).length;
  }
  return summary;
}

/** The titles an import looks up: those with watches, and those on the lists picked. */
export function titlesToMatch(file: ImportFile, lists: ReadonlySet<string>): ImportTitle[] {
  const listed = new Set(file.lists.filter((list) => lists.has(list.key)).flatMap((list) => list.items.map((item) => item.titleKey)));
  return file.titles.filter((title) => title.watches.length > 0 || listed.has(title.key));
}

/** Items in batches of at most `size`, and (as JSON) about `chars` characters: a request stays small. */
export function batches<T>(items: readonly T[], size: number, chars = 400_000): T[][] {
  const result: T[][] = [];
  let current: T[] = [];
  let length = 0;
  for (const item of items) {
    const itemLength = JSON.stringify(item).length;
    if (current.length > 0 && (current.length >= size || length + itemLength > chars)) {
      result.push(current);
      current = [];
      length = 0;
    }
    current.push(item);
    length += itemLength;
  }
  if (current.length > 0) result.push(current);
  return result;
}
