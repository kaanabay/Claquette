import "server-only";
import { and, asc, avg, count, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { entries, entryProgress, mediaItems, mediaTypes, rounds, users, workflowStates } from "@/db/schema";
import { formatDate } from "@/lib/dates";
import { getChallengeAccess } from "@/modules/challenges/context";
import { todayIn } from "@/modules/challenges/domain/cadence";
import { isRoundless } from "@/modules/challenges/domain/strategies";
import { planningRules, roundLabel } from "@/modules/challenges/planning";
import { progressLabel } from "@/modules/entries/labels";
import { isOffRound, OFF_ROUND } from "@/modules/entries/placement";
import { getListPage } from "@/modules/lists/queries";
import { titleColumns } from "@/modules/media/columns";
import type { ExportDoc } from "./document";

/** A personal list as anyone who may see it sees it (the owner, or anyone for a public list). */
export async function getListExport(viewerId: string | null, listId: string): Promise<ExportDoc | null> {
  const data = await getListPage(viewerId, listId); // in the list's saved order
  if (!data) return null;
  const { list, items } = data;
  return {
    kind: "list",
    title: list.title,
    subtitle: [`Hazırlayan: ${list.ownerName}`, data.countsLabel, list.isRanked ? "sıralı" : null].filter(Boolean).join(" · "),
    items: items.map((item, index) => ({
      group: null,
      rank: index + 1,
      title: item.media.title,
      originalTitle: item.media.originalTitle,
      internationalTitle: item.media.internationalTitle,
      seasonNumber: item.media.seasonNumber,
      year: item.media.year,
      creators: item.media.creators,
      type: item.type.label,
      icon: item.type.icon,
      imageUrl: item.media.imageUrl,
      note: item.note,
      status: null,
      addedBy: null,
      rating: null,
      ratingCount: 0,
      myStatus: null,
      myRating: null,
      link: item.media.externalUrl,
      addedAt: item.addedAt,
    })),
  };
}

const recipient = alias(users, "recipient");

/**
 * Every item of a shared list, round by round (then suggestions or the pool, then "Tur dışı"), for its
 * group's members. A box ("Öneri kutusu") has no rounds: its items go by who suggested them to whom.
 */
export async function getChallengeExport(userId: string, challengeId: string): Promise<ExportDoc | null> {
  const access = await getChallengeAccess(challengeId, userId);
  if (!access) return null;
  const { challenge } = access;

  const [rows, ratings] = await Promise.all([
    db
      .select({
        id: entries.id,
        pitch: entries.pitch,
        createdAt: entries.createdAt,
        roundIndex: rounds.index,
        roundStartsOn: rounds.startsOn,
        roundEndsOn: rounds.endsOn,
        ...titleColumns,
        mediaType: mediaItems.mediaType,
        year: mediaItems.year,
        creators: mediaItems.creators,
        imageUrl: mediaItems.imageUrl,
        externalUrl: mediaItems.externalUrl,
        type: mediaTypes.label,
        icon: mediaTypes.icon,
        state: workflowStates.label,
        stateCategory: workflowStates.category,
        addedBy: users.name,
        recipientName: recipient.name,
        myStatus: entryProgress.status,
        myRating: entryProgress.rating,
      })
      .from(entries)
      .innerJoin(mediaItems, eq(mediaItems.id, entries.mediaItemId))
      .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
      .innerJoin(workflowStates, eq(workflowStates.id, entries.stateId))
      .leftJoin(rounds, eq(rounds.id, entries.roundId))
      .leftJoin(users, eq(users.id, entries.suggestedBy))
      .leftJoin(recipient, eq(recipient.id, entries.suggestedFor))
      .leftJoin(entryProgress, and(eq(entryProgress.entryId, entries.id), eq(entryProgress.userId, userId)))
      .where(eq(entries.challengeId, challenge.id))
      // Without a round: what waits for one (and what was dropped there) first, "Tur dışı" last.
      .orderBy(
        sql`${rounds.index} asc nulls last`,
        sql`case when ${rounds.index} is null and ${workflowStates.category} in ('active', 'done') then 1 else 0 end`,
        asc(entries.createdAt),
      ),
    db
      .select({ entryId: entryProgress.entryId, average: avg(entryProgress.rating), total: count(entryProgress.rating) })
      .from(entryProgress)
      .innerJoin(entries, eq(entries.id, entryProgress.entryId))
      .where(eq(entries.challengeId, challenge.id))
      .groupBy(entryProgress.entryId),
  ]);

  const byEntry = new Map(ratings.map((row) => [row.entryId, row]));
  const unplaced = planningRules(challenge) ? "Öneri" : challenge.strategy === "pool" ? "Havuz" : null;
  const box = isRoundless(challenge.strategy);
  const pairOf = (row: (typeof rows)[number]) => `${row.addedBy ?? "?"} → ${row.recipientName ?? "?"}`;
  // A box: pair by pair (oldest first within each), so each pair reads as one group.
  const ordered = box ? [...rows].sort((a, b) => pairOf(a).localeCompare(pairOf(b), "tr")) : rows;
  return {
    kind: "challenge",
    title: challenge.title,
    subtitle: `${challenge.groupName} · ${rows.length} öge · ${formatDate(todayIn(challenge.timezone))}`,
    groupColumn: box ? "Kimden → kime" : undefined,
    items: ordered.map((row) => {
      const rating = byEntry.get(row.id);
      return {
        group: box
          ? pairOf(row)
          : row.roundIndex !== null && row.roundStartsOn
            ? roundLabel(challenge, { index: row.roundIndex, startsOn: row.roundStartsOn, endsOn: row.roundEndsOn })
            : isOffRound({ roundId: null, category: row.stateCategory })
              ? OFF_ROUND
              : unplaced,
        rank: null,
        title: row.title,
        originalTitle: row.originalTitle,
        internationalTitle: row.internationalTitle,
        seasonNumber: row.seasonNumber,
        year: row.year,
        creators: row.creators,
        type: row.type,
        icon: row.icon,
        imageUrl: row.imageUrl,
        note: row.pitch,
        status: row.state,
        addedBy: row.addedBy,
        rating: rating?.average ? Number(rating.average) : null,
        ratingCount: rating?.total ?? 0,
        myStatus: row.myStatus ? progressLabel(row.myStatus, row.mediaType) : null,
        myRating: row.myRating,
        link: row.externalUrl,
        addedAt: row.createdAt,
      };
    }),
  };
}
