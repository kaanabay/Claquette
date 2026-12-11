import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { challenges, diaryEntries, entries, entryProgress, groupMembers, lists, mediaItems, mediaTypes } from "@/db/schema";
import type { FilterKey } from "@/lib/search-text";
import { toDayValue } from "@/lib/short-date";
import { todayIn } from "@/modules/challenges/domain/cadence";
import { listMyPicks, loadListsHolding } from "@/modules/lists/queries";
import { titleColumns } from "@/modules/media/columns";
import { mediaFilterKey } from "@/modules/media/filter-key";
import { listMediaTypes } from "@/modules/media/service";
import type { Viewer } from "@/modules/lists/domain";
import { compareDays, entryIsVisible } from "./domain";
import { watchesIn } from "./year";

const diaryMedia = {
  id: mediaItems.id,
  ...titleColumns,
  year: mediaItems.year,
  creators: mediaItems.creators,
  imageUrl: mediaItems.imageUrl,
  mediaType: mediaItems.mediaType,
};

/** One finish on its day: a diary row (the person's to change), or an item finished in a shared list. */
export type DiaryRow = {
  key: string;
  /** "2026-12-06"; null for a row finished elsewhere whose date isn't known. */
  day: string | null;
  createdAt: Date;
  media: { id: string; title: string; originalTitle: string | null; internationalTitle: string | null; seasonNumber: number | null; year: number | null; creators: string[]; imageUrl: string | null; mediaType: string };
  type: { icon: string; label: string };
  rating: number | null;
  rewatch: boolean;
  note: string | null;
  source:
    | { kind: "diary"; id: string; listId: string | null; listTitle: string | null; isPrivate: boolean; visibleToOthers: boolean }
    | { kind: "shared"; entryId: string; title: string };
  filterKey: FilterKey;
};

/** Rows newest day first, those without a day last; on one day, the latest written first. */
const byDay = (a: DiaryRow, b: DiaryRow) => compareDays(a.day, b.day) || b.createdAt.getTime() - a.createdAt.getTime();

/**
 * A person's diary as the viewer may see it: every diary row (others: only `entryIsVisible` ones) and
 * every item they finished in the shared lists of `groupIds` ("all" for the site admin), on its day.
 * Watching something again is another row. Newest first.
 */
export async function loadDiary(
  personId: string,
  scope: { groupIds: readonly string[] | "all"; viewer: Viewer },
): Promise<DiaryRow[]> {
  const noGroups = scope.groupIds !== "all" && scope.groupIds.length === 0;
  const [own, shared] = await Promise.all([
    db
      .select({
        id: diaryEntries.id,
        day: diaryEntries.watchedOn,
        createdAt: diaryEntries.createdAt,
        rating: diaryEntries.rating,
        rewatch: diaryEntries.rewatch,
        note: diaryEntries.note,
        isPrivate: diaryEntries.isPrivate,
        listId: lists.id,
        listTitle: lists.title,
        listVisibility: lists.visibility,
        media: diaryMedia,
        type: { icon: mediaTypes.icon, label: mediaTypes.label },
      })
      .from(diaryEntries)
      .innerJoin(mediaItems, eq(mediaItems.id, diaryEntries.mediaItemId))
      .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
      .leftJoin(lists, eq(lists.id, diaryEntries.listId))
      .where(eq(diaryEntries.userId, personId)),
    noGroups
      ? Promise.resolve([])
      : db
          .select({
            entryId: entries.id,
            challengeTitle: challenges.title,
            completedAt: entryProgress.completedAt,
            updatedAt: entryProgress.updatedAt,
            rating: entryProgress.rating,
            media: diaryMedia,
            type: { icon: mediaTypes.icon, label: mediaTypes.label },
          })
          .from(entryProgress)
          .innerJoin(entries, eq(entries.id, entryProgress.entryId))
          .innerJoin(challenges, eq(challenges.id, entries.challengeId))
          .innerJoin(mediaItems, eq(mediaItems.id, entries.mediaItemId))
          .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
          .where(
            and(
              eq(entryProgress.userId, personId),
              eq(entryProgress.status, "completed"),
              scope.groupIds === "all" ? undefined : inArray(challenges.groupId, [...scope.groupIds]),
            ),
          ),
  ]);

  const rows: DiaryRow[] = [];
  for (const row of own) {
    // "Others" on the person's own page: the people in their groups.
    const visibleToOthers = entryIsVisible("contact", row);
    if (!entryIsVisible(scope.viewer, row)) continue;
    rows.push({
      key: `d:${row.id}`,
      day: row.day,
      createdAt: row.createdAt,
      media: row.media,
      type: row.type,
      rating: row.rating,
      rewatch: row.rewatch,
      note: row.note,
      source: { kind: "diary", id: row.id, listId: row.listId, listTitle: row.listTitle, isPrivate: row.isPrivate, visibleToOthers },
      filterKey: { ...mediaFilterKey(row.media, [row.listTitle, row.note]), id: row.id },
    });
  }
  for (const row of shared) {
    const finishedAt = row.completedAt ?? row.updatedAt;
    rows.push({
      key: `s:${row.entryId}`,
      day: toDayValue(finishedAt),
      createdAt: finishedAt,
      media: row.media,
      type: row.type,
      rating: row.rating,
      rewatch: false,
      note: null,
      source: { kind: "shared", entryId: row.entryId, title: row.challengeTitle },
      filterKey: { ...mediaFilterKey(row.media, [row.challengeTitle]), id: row.entryId },
    });
  }
  return rows.sort(byDay);
}

/** The person's own diary page: every row, what the add form offers, and which items their lists hold. */
export async function getDiaryPage(userId: string) {
  const memberships = await db.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, userId));
  const [rows, mediaTypes] = await Promise.all([
    loadDiary(userId, { groupIds: memberships.map((group) => group.id), viewer: "owner" }),
    listMediaTypes(),
  ]);
  const [picks, holding] = await Promise.all([
    listMyPicks(
      userId,
      mediaTypes.map((type) => type.slug),
    ),
    loadListsHolding(
      userId,
      rows.map((row) => row.media.id),
    ),
  ]);
  const year = todayIn("Europe/Istanbul").slice(0, 4);
  // Counted as the year's summary counts (one item on one day once).
  return { rows, mediaTypes, picks, holding: Object.fromEntries(holding), year, thisYear: watchesIn(rows, year).length };
}
