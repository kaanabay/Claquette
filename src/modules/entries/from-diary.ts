import "server-only";
import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { challengeParticipants, challenges, entries, entryProgress, workflowStates } from "@/db/schema";
import { AppError } from "@/lib/action-state";
import { fromDayValue } from "@/lib/short-date";
import { firstWatchSince } from "@/modules/diary/domain";
import type { Watch } from "@/modules/lists/watched";
import type { ProgressStatus } from "./labels";
import { updateProgress } from "./service";

// A watch the person logs anywhere else ("İzledim" on a personal list, "Günlüğe ekle", an import, a
// connection) counts in the shared lists they take part in, as if they pressed "İzledim" there: an item the
// group took on (in a round or "Tur dışı"; never a suggestion waiting for an answer or a pool candidate),
// meant for them, not finished by them yet, and watched on or after the day it came onto the list
// (`firstWatchSince`). Everything else follows from `updateProgress`: the entry may be done, the group hears.

/** An item a watch finished in a shared list, and what "Geri al" needs to take that back. */
export type SharedFinish = { entryId: string; challengeTitle: string; previous: ProgressStatus | null; leftPool: boolean };

/** The shared items these watches would finish for the person, with the day each counts from. */
export async function sharedToFinish(userId: string, watches: readonly Watch[]): Promise<{ entryId: string; challengeTitle: string; day: string }[]> {
  const dated = watches.filter((watch): watch is Watch & { day: string } => watch.day !== null);
  if (dated.length === 0) return [];
  const rows = await db
    .select({ entryId: entries.id, mediaItemId: entries.mediaItemId, createdAt: entries.createdAt, challengeTitle: challenges.title })
    .from(entries)
    .innerJoin(workflowStates, eq(workflowStates.id, entries.stateId))
    .innerJoin(challenges, eq(challenges.id, entries.challengeId))
    .innerJoin(
      challengeParticipants,
      and(eq(challengeParticipants.challengeId, entries.challengeId), eq(challengeParticipants.userId, userId), eq(challengeParticipants.isActive, true)),
    )
    .leftJoin(entryProgress, and(eq(entryProgress.entryId, entries.id), eq(entryProgress.userId, userId)))
    .where(
      and(
        inArray(entries.mediaItemId, [...new Set(dated.map((watch) => watch.mediaItemId))]),
        eq(workflowStates.category, "active"),
        eq(challenges.status, "active"),
        or(isNull(entries.suggestedFor), eq(entries.suggestedFor, userId)),
        or(isNull(entryProgress.status), ne(entryProgress.status, "completed")),
      ),
    );
  return rows.flatMap((row) => {
    const day = firstWatchSince(
      dated.filter((watch) => watch.mediaItemId === row.mediaItemId).map((watch) => watch.day),
      row.createdAt,
    );
    return day ? [{ entryId: row.entryId, challengeTitle: row.challengeTitle, day }] : [];
  });
}

/** Finishes them, each on its own (one that fails, say the person just left the list, is left out). */
export async function finishSharedFromWatches(userId: string, watches: readonly Watch[]): Promise<SharedFinish[]> {
  const finished: SharedFinish[] = [];
  for (const pick of await sharedToFinish(userId, watches)) {
    try {
      const result = await updateProgress(userId, pick.entryId, { status: "completed" }, { finishedOn: fromDayValue(pick.day) });
      finished.push({ entryId: pick.entryId, challengeTitle: pick.challengeTitle, previous: result.previous, leftPool: result.leftPool });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
    }
  }
  return finished;
}

/** "Geri al": each finish goes back to what the person had there (a pool candidate back to the pool). */
export async function undoSharedFinishes(userId: string, finishes: readonly Pick<SharedFinish, "entryId" | "previous" | "leftPool">[]): Promise<void> {
  for (const finish of finishes) {
    try {
      await updateProgress(userId, finish.entryId, { status: finish.previous ?? "planned" }, { backToPool: finish.leftPool });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
    }
  }
}
