// The diary ("Günlük") as pure rules: who sees a row, how rows group by month, what the notices say.
// See diary_entries in the schema for what a row is.
import { z } from "zod";
import { toDayValue } from "@/lib/short-date";
import { canViewList, type ListVisibility, type Viewer } from "@/modules/lists/domain";

/**
 * Whether a diary row shows to the viewer (someone else: on a profile, the year summary). One marked on a
 * list follows that list now (`canViewList`). One without a list (logged directly, or its list deleted
 * since) follows its own flag; only people who may see the profile get that far.
 */
export function entryIsVisible(
  viewer: Viewer,
  entry: { listId: string | null; listVisibility: ListVisibility | null; isPrivate: boolean },
): boolean {
  if (viewer === "owner") return true;
  return entry.listId !== null ? entry.listVisibility !== null && canViewList(entry.listVisibility, viewer) : !entry.isPrivate;
}

/**
 * A logged day counts as a rewatch when asked to, or when the person has a row for the item before it.
 * A row without a day (finished elsewhere, date unknown) is before nothing and after nothing.
 */
export function isRewatch(asked: boolean, earlierDays: readonly (string | null)[], day: string | null): boolean {
  return asked || (day !== null && earlierDays.some((earlier) => earlier !== null && earlier < day));
}

/** How long a diary note may be (an imported review included). */
export const DIARY_NOTE_MAX = 10000;

/** Where rows without a day go in the diary: last, under this name. */
export const UNDATED_LABEL = "Tarihsiz";

const MONTH = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });

/** "2026-12" → "Aralık 2026". */
export const monthLabel = (month: string): string => MONTH.format(new Date(`${month}-01T00:00:00Z`));

/**
 * Rows (newest first, those without a day last) in month groups, newest month first, each keeping the
 * rows' order; rows without a day make the last group ("Tarihsiz").
 */
export function groupByMonth<T extends { day: string | null }>(rows: readonly T[]): { month: string; label: string; rows: T[] }[] {
  const groups: { month: string; label: string; rows: T[] }[] = [];
  for (const row of rows) {
    const month = row.day?.slice(0, 7) ?? "undated";
    const last = groups.at(-1);
    if (last?.month === month) last.rows.push(row);
    else groups.push({ month, label: row.day ? monthLabel(month) : UNDATED_LABEL, rows: [row] });
  }
  return groups;
}

/** Newest day first, rows without a day last. */
export function compareDays(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b.localeCompare(a);
}

/** A diary row and a finish of the same item at most this many days apart are one watch, logged in two places. */
export const SAME_WATCH_DAYS = 7;

/**
 * Whether a watch on `day` came after an item took its place (on a list, in a shared list) at `since`:
 * only such a watch takes it off a list or finishes it there. One on that same day counts; one without a
 * day never does (when it happened is unknown), nor does an older one (an import's history, say).
 */
export const watchedSince = (day: string | null, since: Date): boolean => day !== null && day >= toDayValue(since);

/** The earliest of these days that counts after `since` (`watchedSince`), or null when none does. */
export function firstWatchSince(days: readonly (string | null)[], since: Date): string | null {
  const counted = days.filter((day): day is string => watchedSince(day, since)).sort();
  return counted[0] ?? null;
}

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/**
 * Which of the person's diary rows each shared list's finish is the same watch as (an import or a diary
 * entry beside "Bitirdim" in a shared list): a row of the same item on the nearest day at most
 * SAME_WATCH_DAYS away (the later on a tie), else one without a day. A finish with neither is its own watch.
 */
export function pairSharedFinishes<R extends { media: { id: string }; day: string | null }, F extends { media: { id: string }; day: string }>(
  rows: readonly R[],
  finishes: readonly F[],
): Map<F, R> {
  const pairs = new Map<F, R>();
  for (const finish of finishes) {
    const same = rows.filter((row) => row.media.id === finish.media.id);
    const near = same
      .filter((row): row is R & { day: string } => row.day !== null && Math.abs(dayNumber(row.day) - dayNumber(finish.day)) <= SAME_WATCH_DAYS)
      .sort((a, b) => Math.abs(dayNumber(a.day) - dayNumber(finish.day)) - Math.abs(dayNumber(b.day) - dayNumber(finish.day)) || b.day.localeCompare(a.day))[0];
    const row = near ?? same.find((candidate) => candidate.day === null);
    if (row) pairs.set(finish, row);
  }
  return pairs;
}

/** "“Stalker” günlüğüne eklendi." / "3 öge günlüğüne eklendi." */
export const loggedNotice = (count: number, title?: string): string =>
  count === 1 && title ? `“${title}” günlüğüne eklendi.` : `${count} öge günlüğüne eklendi.`;

/** "“Stalker” günlüğünden silindi." */
export const deletedNotice = (title: string): string => `“${title}” günlüğünden silindi.`;

/** Everything it takes to put a deleted row back as it was ("Geri al"). */
export const diarySnapshotSchema = z.object({
  id: z.uuid(),
  mediaItemId: z.uuid(),
  watchedOn: z.iso.date().nullable(),
  rating: z.number().int().min(1).max(10).nullable(),
  rewatch: z.boolean(),
  note: z.string().max(DIARY_NOTE_MAX).nullable(),
  listId: z.uuid().nullable(),
  isPrivate: z.boolean(),
  createdAt: z.coerce.date(),
});

export type DiarySnapshot = z.infer<typeof diarySnapshotSchema>;

/** The media types among rows, most first, for a page's type filter. */
export function countTypes(
  rows: readonly { media: { mediaType: string }; type: { icon: string; label: string } }[],
): { slug: string; label: string; icon: string; count: number }[] {
  const counts = new Map<string, { slug: string; label: string; icon: string; count: number }>();
  for (const row of rows) {
    const known = counts.get(row.media.mediaType);
    if (known) known.count += 1;
    else counts.set(row.media.mediaType, { slug: row.media.mediaType, label: row.type.label, icon: row.type.icon, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}
