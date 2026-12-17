// A year of someone's diary in numbers ("2026 özeti"), as pure rules over the rows the viewer may see.

/** What a summary reads from a diary row (`DiaryRow` has all of it). */
export type YearRow = {
  /** "2026-12-06"; null (a row without a day) counts in no year. */
  day: string | null;
  createdAt: Date;
  media: { id: string; creators: readonly string[]; mediaType: string };
  type: { icon: string; label: string };
  rating: number | null;
  rewatch: boolean;
  source: { kind: "diary" | "shared" };
};

export type YearSummary<T extends YearRow> = {
  year: string;
  /** Every watch of the year (one item on one day counts once). */
  watches: number;
  /** Different items among them. */
  items: number;
  rewatches: number;
  /** Watches per media type, most first. */
  types: { slug: string; label: string; icon: string; count: number }[];
  /** Watches per month, January first. */
  months: number[];
  /** The month with the most watches (the earliest of a tie). */
  busiestMonth: { index: number; count: number } | null;
  averageRating: number | null;
  ratingCount: number;
  /** Best-rated items, an item once with its best rating; the later watch first on a tie. */
  topRated: T[];
  /** Names (directors, authors, artists) behind at least two different items, most first. */
  topCreators: { name: string; count: number; works: CreatorWork<T>[] }[];
  first: T;
  last: T;
};

/** An item of a name's year: its latest watch of the year, and how many times it was watched. */
export type CreatorWork<T> = { row: T; times: number };

const TOP = 5;

/** A row that has a day. */
export type Dated<T extends { day: string | null }> = T & { day: string };

const isDated = <T extends { day: string | null }>(row: T): row is Dated<T> => row.day !== null;

/** Years that have rows, newest first. */
export function yearsOf(rows: readonly { day: string | null }[]): string[] {
  return [...new Set(rows.filter(isDated).map((row) => row.day.slice(0, 4)))].sort((a, b) => b.localeCompare(a));
}

/**
 * The year's watches, oldest first. One item on one day counts once (an "İzledim" on a personal list
 * and a finish in a shared list on the same day are one watch): the rated row wins, then the diary's.
 */
export function watchesIn<T extends YearRow>(rows: readonly T[], year: string): Dated<T>[] {
  const byKey = new Map<string, Dated<T>>();
  for (const row of rows) {
    if (!isDated(row) || !row.day.startsWith(`${year}-`)) continue;
    const key = `${row.media.id}|${row.day}`;
    const known = byKey.get(key);
    if (!known || rank(row) > rank(known)) byKey.set(key, known ? { ...row, rewatch: row.rewatch || known.rewatch } : row);
  }
  return [...byKey.values()].sort((a, b) => a.day.localeCompare(b.day) || a.createdAt.getTime() - b.createdAt.getTime());
}

const rank = (row: YearRow) => (row.rating !== null ? 2 : 0) + (row.source.kind === "diary" ? 1 : 0);

/** The year in numbers; null when nothing of it shows. */
export function yearSummary<T extends YearRow>(rows: readonly T[], year: string): YearSummary<Dated<T>> | null {
  const watches = watchesIn(rows, year);
  if (watches.length === 0) return null;

  const types = new Map<string, { slug: string; label: string; icon: string; count: number }>();
  const months = Array.from({ length: 12 }, () => 0);
  const best = new Map<string, Dated<T>>();
  // Per name, its items: the latest watch of each (watches come oldest first) and how many there were.
  const creators = new Map<string, Map<string, CreatorWork<Dated<T>>>>();
  let ratingSum = 0;
  let ratingCount = 0;
  for (const watch of watches) {
    const type = types.get(watch.media.mediaType);
    if (type) type.count += 1;
    else types.set(watch.media.mediaType, { slug: watch.media.mediaType, ...watch.type, count: 1 });
    months[Number(watch.day.slice(5, 7)) - 1] += 1;
    if (watch.rating !== null) {
      ratingSum += watch.rating;
      ratingCount += 1;
      const known = best.get(watch.media.id);
      // Watches come oldest first, so ">=" keeps the later one of a tie.
      if (!known || watch.rating >= (known.rating ?? 0)) best.set(watch.media.id, watch);
    }
    for (const name of watch.media.creators) {
      const trimmed = name.trim();
      if (!trimmed) continue;
      const items = creators.get(trimmed) ?? new Map<string, CreatorWork<Dated<T>>>();
      items.set(watch.media.id, { row: watch, times: (items.get(watch.media.id)?.times ?? 0) + 1 });
      creators.set(trimmed, items);
    }
  }

  const peak = Math.max(...months);
  return {
    year,
    watches: watches.length,
    items: new Set(watches.map((watch) => watch.media.id)).size,
    rewatches: watches.filter((watch) => watch.rewatch).length,
    types: [...types.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "tr")),
    months,
    busiestMonth: { index: months.indexOf(peak), count: peak },
    averageRating: ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 10) / 10 : null,
    ratingCount,
    topRated: [...best.values()].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.day.localeCompare(a.day)).slice(0, TOP),
    topCreators: [...creators]
      .map(([name, items]) => ({
        name,
        count: items.size,
        // In the order they were (last) watched, as the year went.
        works: [...items.values()].sort((a, b) => a.row.day.localeCompare(b.row.day) || a.row.createdAt.getTime() - b.row.createdAt.getTime()),
      }))
      .filter((creator) => creator.count >= 2)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"))
      .slice(0, TOP),
    first: watches[0],
    last: watches[watches.length - 1],
  };
}

const MONTH_NAME = new Intl.DateTimeFormat("tr-TR", { month: "long", timeZone: "UTC" });
const MONTH_SHORT = new Intl.DateTimeFormat("tr-TR", { month: "short", timeZone: "UTC" });
const monthDate = (index: number) => new Date(Date.UTC(2026, index, 1));

/** 0 → "Ocak". */
export const monthName = (index: number): string => MONTH_NAME.format(monthDate(index));

/** 0 → "Oca". */
export const monthShort = (index: number): string => MONTH_SHORT.format(monthDate(index));

/** "48 kayıt · 30 film · 12 kitap · 6 dizi" */
export function summaryLine(summary: Pick<YearSummary<YearRow>, "watches" | "types">): string {
  return [`${summary.watches} kayıt`, ...summary.types.map((type) => `${type.count} ${type.label.toLocaleLowerCase("tr-TR")}`)].join(" · ");
}

/** A year in the address: four digits, from 2000 to this year. */
export function parseYear(value: string, thisYear: string): string | null {
  return /^\d{4}$/.test(value) && value >= "2000" && value <= thisYear ? value : null;
}
