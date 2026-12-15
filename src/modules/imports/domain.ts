// Importing history from Letterboxd, Goodreads and Trakt, as pure rules: what an export says (titles, the
// times each was finished, lists), and how that merges with what the person already has in Claquette.
// The export is read in the browser (archive.ts); the server finds each title in the catalog (match.ts)
// and writes (service.ts). An import is the person's own history: it adds nothing to shared lists (a new watch
// only counts there as any watch does).
import type { ImportSeen } from "@/db/schema";
import { DIARY_NOTE_MAX, SAME_WATCH_DAYS } from "@/modules/diary/domain";
import { titleFold } from "@/modules/media/providers/matching";

export type ImportSource = "letterboxd" | "goodreads" | "trakt";

export const SOURCE_LABEL: Record<ImportSource, string> = { letterboxd: "Letterboxd", goodreads: "Goodreads", trakt: "Trakt" };

/** "Letterboxd'daki", "Goodreads'teki", "Trakt'taki": the site's name with "-daki", as Turkish says it. */
export const SOURCE_AT: Record<ImportSource, string> = { letterboxd: "Letterboxd'daki", goodreads: "Goodreads'teki", trakt: "Trakt'taki" };

/** One time a title was finished on the other site; `day` null when the site has no date for it. */
export type SourceWatch = {
  /** The site's own name for this watch, kept on the diary row: the same file again finds it. */
  key: string;
  day: string | null;
  /** 1–10, as Claquette keeps ratings (five stars with halves). */
  rating: number | null;
  rewatch: boolean;
  note: string | null;
  /** Where Claquette has values of its own for this watch, keep them (the person's pick on the preview). */
  keep?: boolean;
  /** When the source says it was marked (Trakt), read in the browser only: it never goes to the server. */
  at?: string;
};

/** A title of the export (a film, a book, a season) and every time it was finished. */
export type ImportTitle = {
  /** "film:the godfather|1972", "book:4671", "movie:1398" (by TMDB id), "season:1399:2". */
  key: string;
  mediaType: "movie" | "book" | "tv";
  title: string;
  year: number | null;
  /** A book's authors (a film's director isn't in a Letterboxd export). */
  creators: string[];
  isbns: string[];
  watches: SourceWatch[];
  /** TMDB's id when the export names it (Trakt; a season's is its series'): found without a search. */
  tmdb?: number | null;
  /** A season of a series (Trakt): its number. */
  season?: number | null;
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

/** A season of a series as Trakt has it: each episode play (a season counts as finished once every episode is). */
export type SeasonPlays = {
  /** "season:1399:2" (TMDB's series id, the season). */
  key: string;
  show: { title: string; year: number | null; tmdb: number | null };
  season: number;
  plays: { episode: number; at: string }[];
  /** The person's rating of the season, or of the series (it goes to the last season finished). */
  rating: number | null;
  showRating: number | null;
};

export type ImportFile = { source: ImportSource; titles: ImportTitle[]; lists: ImportList[]; seasons?: SeasonPlays[] };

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

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTML entities as text ("&amp;", "&#39;", "&#x27;"); an unknown or invalid one stays as it is. */
export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** A review as a diary note: HTML line breaks as new lines, tags out, at most DIARY_NOTE_MAX; empty → null. */
export function cleanNote(value: string): string | null {
  const text = decodeEntities(
    value
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>\s*/gi, "\n\n")
      .replace(/<[^>]+>/g, ""),
  )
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
  /** The sources one of whose watches is this row (its own import key's, and linked ones). */
  sources: readonly ImportSource[];
};

/** A watch an earlier import brought, as its link says: the row it went to, and what the source said then. */
export type WatchLink = { entryId: string; merged: boolean; seen: ImportSeen | null };

export type ChangedField = "day" | "rating" | "note" | "rewatch";

/** What changes on an existing row. */
export type RowUpdate = {
  row: ExistingRow;
  set: { day?: string; rating?: number; note?: string; rewatch?: boolean; importKey?: string };
  fields: ChangedField[];
  /** Of `fields`, those Claquette had another value for (a conflict the source won). */
  conflicts: ChangedField[];
};

type FieldValue = string | number | boolean | null;

/** A watch the source and Claquette disagree on: the person picks which wins (`SourceWatch.keep`). */
export type Conflict = { key: string; row: ExistingRow; fields: { field: ChangedField; ours: FieldValue; theirs: FieldValue }[] };

/** A link to write after the run: to an existing row, or to the row an insert makes (by its watch key). */
export type LinkWrite = { key: string; entryId: string | null; insertKey: string | null; merged: boolean; seen: ImportSeen };

export type TitlePlan = {
  inserts: SourceWatch[];
  updates: RowUpdate[];
  conflicts: Conflict[];
  links: LinkWrite[];
  /** Watches an earlier import brought whose row the person has deleted since: they stay away. */
  dismissed: string[];
};

/** A Claquette row and a dated watch at most this many days apart are the same watch, logged on different days. */
export const PAIR_WINDOW_DAYS = SAME_WATCH_DAYS;

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** A short hash of a note (cyrb53): what a link keeps of it, never the text. */
export function noteHash(note: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < note.length; i++) {
    const code = note.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** What a link keeps of a watch: the source's own values. */
export const seenOf = (watch: SourceWatch): ImportSeen => ({ day: watch.day, rating: watch.rating, rewatch: watch.rewatch, note: watch.note === null ? null : noteHash(watch.note) });

/** The source a watch key names ("trakt:history:1" → "trakt"). */
export const sourceOfKey = (key: string) => key.slice(0, key.indexOf(":")) as ImportSource;

const comparable = (field: ChangedField, value: FieldValue) => (field === "note" && typeof value === "string" ? noteHash(value) : value);

/**
 * How a title's watches merge into the person's diary rows for it:
 * 1. A watch an import brought before goes where its link says. If the person deleted that row since, the
 *    watch stays away (`dismissed`); rows written before links were kept are found by their import key.
 * 2. A dated watch is a row logged on the same day, else the nearest within PAIR_WINDOW_DAYS that no other
 *    watch of this source is (those are other watches of it): the same watch, logged on two sites.
 * 3. A first watch (not a rewatch) with a day takes a row without one: the same watch, its day now known
 *    (a Letterboxd "watched" row, once the film is in the diary).
 * 4. The other dated watches are new rows. A watch without a day is a new row only when the title has no
 *    other row; otherwise its rating and note go to the latest row, unless that row's own watch brought one.
 * On a pair a field changes only where the source has a value. What the source said last time (`seen`)
 * tells who changed what since: a value changed only in Claquette stays, one changed only at the source is
 * taken. Where both have values of their own (a conflict), the source's wins unless the watch says `keep`.
 * Nothing is cleared, nothing deleted.
 */
export function planTitle(
  source: ImportSource,
  watches: readonly SourceWatch[],
  existing: readonly ExistingRow[],
  links: ReadonlyMap<string, WatchLink> = new Map(),
): TitlePlan {
  const rowById = new Map(existing.map((row) => [row.id, row]));
  const pairs = new Map<SourceWatch, { row: ExistingRow; seen: ImportSeen | null }>();
  const holder = new Map<string, SourceWatch>();
  const dismissed: string[] = [];
  const merged = new Map<SourceWatch, ImportSeen | null>();
  const pair = (watch: SourceWatch, row: ExistingRow, seen: ImportSeen | null) => {
    pairs.set(watch, { row, seen });
    holder.set(row.id, watch);
  };
  const open = (watch: SourceWatch) => !pairs.has(watch) && !merged.has(watch) && !dismissed.includes(watch.key);
  const holds = (row: ExistingRow) => row.sources.includes(source);

  for (const watch of watches) {
    const link = links.get(watch.key);
    if (!link) continue;
    const row = rowById.get(link.entryId);
    if (link.merged && watch.day !== null) continue; // given a day since: it pairs like a new watch
    if (link.merged || (row && holder.has(row.id))) merged.set(watch, link.seen);
    else if (!row) dismissed.push(watch.key);
    else pair(watch, row, link.seen);
  }
  for (const watch of watches.filter(open)) {
    const row = existing.find((candidate) => candidate.importKey === watch.key && !holder.has(candidate.id));
    if (row) pair(watch, row, null);
  }
  for (const watch of watches.filter((candidate) => candidate.day !== null && open(candidate))) {
    const row = existing.find((candidate) => !holder.has(candidate.id) && candidate.day === watch.day);
    if (row) pair(watch, row, null);
  }
  const near = watches
    .filter((watch): watch is SourceWatch & { day: string } => watch.day !== null && open(watch))
    .flatMap((watch) =>
      existing
        .filter((row) => row.day !== null && !holder.has(row.id) && !holds(row))
        .map((row) => ({ watch, row, distance: Math.abs(dayNumber(watch.day) - dayNumber(row.day!)) }))
        .filter((candidate) => candidate.distance <= PAIR_WINDOW_DAYS),
    )
    .sort((a, b) => a.distance - b.distance);
  for (const { watch, row } of near) {
    if (open(watch) && !holder.has(row.id)) pair(watch, row, null);
  }
  const firsts = watches.filter((watch) => watch.day !== null && !watch.rewatch && open(watch)).sort((a, b) => a.day!.localeCompare(b.day!));
  for (const watch of firsts) {
    const free = existing.find((row) => row.day === null && !holder.has(row.id) && !holds(row));
    if (free) {
      pair(watch, free, null);
      continue;
    }
    // A row an undated watch of this source holds: that watch's rating and note go to the latest row now.
    const held = existing.find((row) => row.day === null && holder.get(row.id)?.day === null);
    if (!held) continue;
    const undated = holder.get(held.id)!;
    const { seen } = pairs.get(undated)!;
    pairs.delete(undated);
    merged.set(undated, seen);
    pair(watch, held, seen);
  }

  const updates = new Map<string, RowUpdate>();
  const conflicts = new Map<SourceWatch, Conflict>();
  const updateOf = (row: ExistingRow) => {
    const update = updates.get(row.id) ?? { row, set: {}, fields: [], conflicts: [] };
    updates.set(row.id, update);
    return update;
  };
  const current = (row: ExistingRow, field: ChangedField): FieldValue => updates.get(row.id)?.set[field] ?? row[field];
  const change = (row: ExistingRow, field: ChangedField, value: FieldValue, conflict: boolean) => {
    const update = updateOf(row);
    Object.assign(update.set, { [field]: value });
    if (!update.fields.includes(field)) update.fields.push(field);
    if (conflict && !update.conflicts.includes(field)) update.conflicts.push(field);
  };
  const merge = (row: ExistingRow, watch: SourceWatch, field: ChangedField, theirs: FieldValue, seen: ImportSeen | null) => {
    const ours = current(row, field);
    if (theirs === null || theirs === false || ours === theirs) return;
    // Unchanged at the source since last time: the value Claquette has now is the person's.
    if (seen && seen[field] === comparable(field, theirs)) return;
    if (ours === null || ours === false || (seen && seen[field] === comparable(field, ours))) {
      change(row, field, theirs, false);
      return;
    }
    const conflict = conflicts.get(watch) ?? { key: watch.key, row, fields: [] };
    conflict.fields.push({ field, ours, theirs });
    conflicts.set(watch, conflict);
    if (!watch.keep) change(row, field, theirs, true);
  };

  for (const [watch, { row, seen }] of pairs) {
    for (const field of ["day", "rating", "note", "rewatch"] as const) merge(row, watch, field, watch[field], seen);
    // The row carries the watch's key, unless it is another source's watch.
    if (row.importKey !== watch.key && (row.importKey === null || sourceOfKey(row.importKey) === source)) updateOf(row).set.importKey = watch.key;
  }

  const originals = new Map<SourceWatch, SourceWatch>();
  const insert = (watch: SourceWatch) => {
    const copy = { ...watch };
    delete copy.keep;
    originals.set(copy, watch);
    return copy;
  };
  const inserts = watches.filter((watch) => watch.day !== null && open(watch)).map(insert);
  const linkWrites: LinkWrite[] = [];
  const dayOf = (row: ExistingRow) => (current(row, "day") as string | null) ?? null;
  for (const watch of watches.filter((candidate) => candidate.day === null && (open(candidate) || merged.has(candidate)))) {
    const seen = merged.get(watch) ?? null;
    if (existing.length === 0 && inserts.length === 0) {
      // Its rows deleted: it stays away too (counted once per title, as one row the person deleted).
      if (!merged.has(watch)) inserts.push(insert(watch));
      else if (dismissed.length === 0) dismissed.push(watch.key);
      continue;
    }
    // The latest row once merged: an existing row (on its new day) or a new one.
    const latestInsert = inserts.filter((candidate) => candidate.day !== null).sort((a, b) => b.day!.localeCompare(a.day!))[0];
    const latestRow = [...existing].sort((a, b) => (dayOf(b) ?? "").localeCompare(dayOf(a) ?? ""))[0];
    if (latestInsert && (!latestRow || (dayOf(latestRow) ?? "") < latestInsert.day!)) {
      latestInsert.rating ??= watch.rating;
      latestInsert.note ??= watch.note;
      linkWrites.push({ key: watch.key, entryId: null, insertKey: latestInsert.key, merged: true, seen: seenOf(watch) });
      continue;
    }
    if (!latestRow) continue;
    const own = holder.get(latestRow.id);
    if (own?.rating == null) merge(latestRow, watch, "rating", watch.rating, seen);
    if (own?.note == null) merge(latestRow, watch, "note", watch.note, seen);
    linkWrites.push({ key: watch.key, entryId: latestRow.id, insertKey: null, merged: true, seen: seenOf(watch) });
  }

  // A new row is a rewatch when the site says so, or when the title has a row on an earlier day.
  const days = [...existing.map(dayOf), ...inserts.map((candidate) => candidate.day)].filter((day): day is string => day !== null);
  for (const candidate of inserts) {
    if (candidate.day !== null && days.some((day) => day < candidate.day!)) candidate.rewatch = true;
  }
  for (const [watch, { row }] of pairs) linkWrites.push({ key: watch.key, entryId: row.id, insertKey: null, merged: false, seen: seenOf(watch) });
  for (const candidate of inserts) linkWrites.push({ key: candidate.key, entryId: null, insertKey: candidate.key, merged: false, seen: seenOf(originals.get(candidate)!) });
  return { inserts, updates: [...updates.values()], conflicts: [...conflicts.values()], links: linkWrites, dismissed };
}

/** "2026-12-06" → "6.12.2026", for the preview of what changes. */
export const shortDay = (day: string | null) => (day ? `${Number(day.slice(8, 10))}.${Number(day.slice(5, 7))}.${day.slice(0, 4)}` : "tarihsiz");

/** "4,5" for a 1–10 rating shown as stars. */
export const stars = (rating: number) => (rating / 2).toLocaleString("tr-TR");

/** What a change does, as the preview says it: "puan 4 → 4,5 yıldız", "gün 12.11.2026 → 10.11.2026" (conflicts apart). */
export function describeUpdate(update: RowUpdate): string[] {
  return update.fields
    .filter((field) => !update.conflicts.includes(field))
    .map((field) => {
      if (field === "day") return `gün ${shortDay(update.row.day)} → ${shortDay(update.set.day ?? null)}`;
      if (field === "rating") return `puan ${update.row.rating ? stars(update.row.rating) : "yok"} → ${stars(update.set.rating!)} yıldız`;
      if (field === "note") return update.row.note ? "not değişiyor" : "not ekleniyor";
      return "“Yeniden” işareti ekleniyor";
    });
}

/** A conflict as the preview says it: "gün: 3.3.2024 / 1.3.2024" (Claquette's first). */
export function describeConflict(conflict: Conflict): string[] {
  return conflict.fields.map(({ field, ours, theirs }) => {
    if (field === "day") return `gün ${shortDay(ours as string)} / ${shortDay(theirs as string)}`;
    if (field === "rating") return `puan ${stars(ours as number)} / ${stars(theirs as number)} yıldız`;
    return "not farklı";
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
