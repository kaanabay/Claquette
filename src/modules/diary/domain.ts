// The diary ("Günlük") as pure rules: who sees a row, how rows group by month, what the notices say.
// See diary_entries in the schema for what a row is.
import { z } from "zod";

/**
 * Whether a diary row shows to someone else (on a profile, to people sharing a group). One marked on a
 * list follows that list now: public = seen. One without a list (logged directly, or its list deleted
 * since) follows its own flag.
 */
export function entryIsVisible(
  viewerIsOwner: boolean,
  entry: { listId: string | null; listVisibility: "private" | "public" | null; isPrivate: boolean },
): boolean {
  if (viewerIsOwner) return true;
  return entry.listId !== null ? entry.listVisibility === "public" : !entry.isPrivate;
}

/** A logged day counts as a rewatch when asked to, or when the person has a row for the item before it. */
export function isRewatch(asked: boolean, earlierDays: readonly string[], day: string): boolean {
  return asked || earlierDays.some((earlier) => earlier < day);
}

const MONTH = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });

/** "2026-12" → "Aralık 2026". */
export const monthLabel = (month: string): string => MONTH.format(new Date(`${month}-01T00:00:00Z`));

/** Rows (newest first) in month groups, newest month first, each keeping the rows' order. */
export function groupByMonth<T extends { day: string }>(rows: readonly T[]): { month: string; label: string; rows: T[] }[] {
  const groups: { month: string; label: string; rows: T[] }[] = [];
  for (const row of rows) {
    const month = row.day.slice(0, 7);
    const last = groups.at(-1);
    if (last?.month === month) last.rows.push(row);
    else groups.push({ month, label: monthLabel(month), rows: [row] });
  }
  return groups;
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
  watchedOn: z.iso.date(),
  rating: z.number().int().min(1).max(10).nullable(),
  rewatch: z.boolean(),
  note: z.string().max(1000).nullable(),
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
