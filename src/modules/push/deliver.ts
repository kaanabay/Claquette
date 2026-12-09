import "server-only";
import { and, eq, lte, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { after } from "next/server";
import { db } from "@/db";
import { activities, challengeParticipants, challenges, entries, groupMembers, groups, users } from "@/db/schema";
import { isNotifiable, notificationHref, notifiedEntry } from "@/modules/notifications/domain";
import { pushConfig } from "./config";
import { activityMessage } from "./domain";
import { devicesFor } from "./queries";
import { pushTo } from "./send";

/** A bell notification is worth a phone's attention for a day; after that the bell has it anyway. */
const ACTIVITY_TTL = 24 * 60 * 60;

/**
 * Sends the activity to the phones of those whose bell shows it, once the response is out (and its
 * transaction committed: a rolled-back activity is simply not found). Outside a request (scripts) it
 * does nothing.
 */
export function pushActivityLater(activityId: string): void {
  if (!pushConfig()) return;
  try {
    after(() => deliverActivity(activityId));
  } catch {
    // Not inside a request: no one to push for.
  }
}

const actorUser = alias(users, "actor");

/** The bell's rule (see getNotifications) for one activity, as pushes. Never throws. */
export async function deliverActivity(activityId: string): Promise<void> {
  try {
    const [activity] = await db
      .select({
        type: activities.type,
        data: activities.data,
        createdAt: activities.createdAt,
        groupId: activities.groupId,
        groupName: groups.name,
        challengeId: activities.challengeId,
        challengeTitle: challenges.title,
        entryId: activities.entryId,
        actorId: activities.actorId,
        actorName: actorUser.name,
        suggestedBy: entries.suggestedBy,
        suggestedFor: entries.suggestedFor,
        strategy: challenges.strategy,
      })
      .from(activities)
      .innerJoin(groups, eq(groups.id, activities.groupId))
      .leftJoin(challenges, eq(challenges.id, activities.challengeId))
      .leftJoin(entries, eq(entries.id, activities.entryId))
      .leftJoin(actorUser, eq(actorUser.id, activities.actorId))
      .where(eq(activities.id, activityId))
      .limit(1);
    if (!activity || !isNotifiable(activity.type, activity.data)) return;

    // Members since before it happened, other than whoever did it; a list's events go to the people
    // taking part in it (since before it happened).
    const members = and(
      eq(groupMembers.groupId, activity.groupId),
      lte(groupMembers.joinedAt, activity.createdAt),
      activity.actorId ? ne(groupMembers.userId, activity.actorId) : undefined,
    );
    const recipients = activity.challengeId
      ? await db
          .select({ userId: groupMembers.userId })
          .from(groupMembers)
          .innerJoin(
            challengeParticipants,
            and(
              eq(challengeParticipants.challengeId, activity.challengeId),
              eq(challengeParticipants.userId, groupMembers.userId),
              eq(challengeParticipants.isActive, true),
              lte(challengeParticipants.joinedAt, activity.createdAt),
            ),
          )
          .where(members)
      : await db.select({ userId: groupMembers.userId }).from(groupMembers).where(members);
    const userIds = recipients.map((row) => row.userId).filter((userId) => isNotifiable(activity.type, activity.data, userId, notifiedEntry(activity)));
    const devices = await devicesFor(userIds, "activity");
    if (devices.length === 0) return;

    const context = activity.challengeTitle ?? activity.groupName;
    const href = notificationHref(activity);
    const tag = activity.challengeId ? `list:${activity.challengeId}` : `group:${activity.groupId}`;
    await Promise.all(
      [...new Set(devices.map((device) => device.userId))].map((userId) =>
        pushTo(
          devices.filter((device) => device.userId === userId),
          activityMessage({
            type: activity.type,
            data: activity.data,
            actorName: activity.actorName,
            forViewer: activity.suggestedFor === userId,
            context,
            href,
            tag,
          }),
          { ttl: ACTIVITY_TTL },
        ),
      ),
    );
  } catch (error) {
    console.warn("[push] activity not pushed:", String((error as Error)?.message ?? error));
  }
}
