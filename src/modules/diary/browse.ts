// Browsing the diary: the order its rows show in, chained like "ORDER BY rating DESC, day ASC", and the
// choices its day, rating and person filters offer. Pure; the page does it in the browser, over every row.

import { formatTitle } from "@/modules/media/titles";
import type { DiaryRow } from "./queries";

export type SortKey = "day" | "rating" | "title" | "year" | "person";
export type SortDir = "asc" | "desc";
export type SortLevel = { key: SortKey; dir: SortDir };

/** The diary's own order: newest day first. */
export const DEFAULT_SORT: readonly SortLevel[] = [{ key: "day", dir: "desc" }];

/** How many orders may be chained ("puan, sonra ad, sonra çıkış yılı"). */
export const MAX_SORT_LEVELS = 3;

/** What a row is ordered by. `created`: when it was written (ms), the last word on a tie. */
export type SortValues = { day: string | null; created: number; rating: number | null; title: string; year: number | null; person: string | null };

export function sortValues(row: Pick<DiaryRow, "day" | "createdAt" | "rating" | "media">): SortValues {
  return {
    day: row.day,
    created: row.createdAt.getTime(),
    rating: row.rating,
    title: formatTitle(row.media),
    year: row.media.year,
    person: row.media.creators.map((name) => name.trim()).find(Boolean) ?? null,
  };
}

const collator = new Intl.Collator("tr", { sensitivity: "base", numeric: true });

function compareLevel(level: SortLevel, a: SortValues, b: SortValues): number {
  const x = a[level.key];
  const y = b[level.key];
  if (x === y) return 0;
  // A row without the value (no day, no rating, no name) goes last either way.
  if (x === null) return 1;
  if (y === null) return -1;
  const order = typeof x === "number" && typeof y === "number" ? x - y : level.key === "day" ? (x < y ? -1 : 1) : collator.compare(String(x), String(y));
  return level.dir === "asc" ? order : -order;
}

/**
 * Rows in the chosen order: level by level, then the oldest day first (unless a level orders by day), then
 * the order they were written in (the way the day goes, when a level orders by it).
 */
export function sortRows<T extends { sort: SortValues }>(rows: readonly T[], levels: readonly SortLevel[]): T[] {
  const byDay = levels.find((level) => level.key === "day");
  const chain: readonly SortLevel[] = byDay ? levels : [...levels, { key: "day", dir: "asc" }];
  const written = byDay?.dir ?? "asc";
  return [...rows].sort((a, b) => {
    for (const level of chain) {
      const order = compareLevel(level, a.sort, b.sort);
      if (order !== 0) return order;
    }
    return written === "asc" ? a.sort.created - b.sort.created : b.sort.created - a.sort.created;
  });
}

export const isDefaultSort = (levels: readonly SortLevel[]) =>
  levels.length === DEFAULT_SORT.length && levels.every((level, index) => level.key === DEFAULT_SORT[index].key && level.dir === DEFAULT_SORT[index].dir);

/** Every order to pick, as the select shows it; `person`: what the people are called ("Yönetmen"). */
export function sortChoices(person: string): { key: SortKey; dir: SortDir; label: string }[] {
  return [
    { key: "day", dir: "desc", label: "Tarih: yeniden eskiye" },
    { key: "day", dir: "asc", label: "Tarih: eskiden yeniye" },
    { key: "rating", dir: "desc", label: "Puan: yüksekten düşüğe" },
    { key: "rating", dir: "asc", label: "Puan: düşükten yükseğe" },
    { key: "title", dir: "asc", label: "Ad: A'dan Z'ye" },
    { key: "title", dir: "desc", label: "Ad: Z'den A'ya" },
    { key: "year", dir: "desc", label: "Çıkış yılı: yeniden eskiye" },
    { key: "year", dir: "asc", label: "Çıkış yılı: eskiden yeniye" },
    { key: "person", dir: "asc", label: `${person}: A'dan Z'ye` },
    { key: "person", dir: "desc", label: `${person}: Z'den A'ya` },
  ];
}

/** The order a new level starts with: the first key not ordered by yet, the day oldest first (ties go so). */
export function nextLevel(levels: readonly SortLevel[]): SortLevel | null {
  const unused: SortLevel[] = [
    { key: "day", dir: "asc" },
    { key: "rating", dir: "desc" },
    { key: "title", dir: "asc" },
    { key: "year", dir: "desc" },
    { key: "person", dir: "asc" },
  ];
  if (levels.length >= MAX_SORT_LEVELS) return null;
  return unused.find((level) => !levels.some((used) => used.key === level.key)) ?? null;
}

/** Levels with one of them changed; another level ordering by the same key gives way. */
export function changeLevel(levels: readonly SortLevel[], index: number, next: SortLevel): SortLevel[] {
  return levels.flatMap((level, at) => (at === index ? [next] : level.key === next.key ? [] : [level]));
}

/** Years among the days with how many each, newest first; and how many have no day. */
export function yearCounts(keys: readonly { day?: string | null }[]): { years: { year: string; count: number }[]; undated: number } {
  const years = new Map<string, number>();
  let undated = 0;
  for (const key of keys) {
    if (key.day === undefined) continue;
    if (key.day === null) undated += 1;
    else years.set(key.day.slice(0, 4), (years.get(key.day.slice(0, 4)) ?? 0) + 1);
  }
  return { years: [...years].map(([year, count]) => ({ year, count })).sort((a, b) => b.year.localeCompare(a.year)), undated };
}

/** The months of a year that have days, January first ("03"), with how many each. */
export function monthCounts(keys: readonly { day?: string | null }[], year: string): { month: string; count: number }[] {
  const months = new Map<string, number>();
  for (const key of keys) {
    if (!key.day?.startsWith(`${year}-`)) continue;
    const month = key.day.slice(5, 7);
    months.set(month, (months.get(month) ?? 0) + 1);
  }
  return [...months].map(([month, count]) => ({ month, count })).sort((a, b) => a.month.localeCompare(b.month));
}

/** Each rating given with how many, highest first; and how many are rated and not. */
export function ratingCounts(keys: readonly { rating?: number | null }[]): { ratings: { rating: number; count: number }[]; rated: number; unrated: number } {
  const ratings = new Map<number, number>();
  let unrated = 0;
  for (const key of keys) {
    if (key.rating === undefined) continue;
    if (key.rating === null) unrated += 1;
    else ratings.set(key.rating, (ratings.get(key.rating) ?? 0) + 1);
  }
  const list = [...ratings].map(([rating, count]) => ({ rating, count })).sort((a, b) => b.rating - a.rating);
  return { ratings: list, rated: list.reduce((sum, rating) => sum + rating.count, 0), unrated };
}

/** The people behind the rows with how many rows each, most first: what the person box suggests. */
export function peopleCounts(rows: readonly { creators: readonly string[] }[], max = 300): { name: string; count: number }[] {
  const people = new Map<string, number>();
  for (const row of rows) {
    for (const name of new Set(row.creators.map((creator) => creator.trim()).filter(Boolean))) people.set(name, (people.get(name) ?? 0) + 1);
  }
  return [...people]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || collator.compare(a.name, b.name))
    .slice(0, max);
}

/**
 * What the person filter calls people: the chosen type's word ("Yönetmen"), else the words of the types the
 * diary holds, most rows first ("Yönetmen, yazar, sanatçı"; three at most).
 */
export function personLabel(types: readonly { slug: string }[], labels: Readonly<Record<string, string>>, picked: string | null): string {
  if (picked && labels[picked]) return labels[picked];
  const words = [...new Set(types.map((type) => labels[type.slug]).filter(Boolean))];
  if (words.length === 0) return "Yaratıcı";
  const shown = words.slice(0, 3).map((word, index) => (index === 0 ? word : word.toLocaleLowerCase("tr-TR")));
  return `${shown.join(", ")}${words.length > 3 ? "…" : ""}`;
}
