import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { pushSettings, pushSubscriptions, sessions } from "@/db/schema";
import { getHome } from "@/modules/home/queries";
import { formatTitle } from "@/modules/media/titles";
import { pushConfig } from "./config";
import { devicesFor } from "./queries";
import { planReminder, type ReminderTask } from "./reminder";
import { pushTo } from "./send";

/** A morning reminder left unread until the evening is old news. */
const REMINDER_TTL = 12 * 60 * 60;

/** What waits for someone, read the way the home page reads it ("Öneri sırası sende", "Bana atananlar"). */
async function reminderTasks(userId: string): Promise<ReminderTask[]> {
  const { turns, awaitingAnswer, assigned } = await getHome(userId);
  return [
    ...turns.map((turn): ReminderTask => ({
      kind: "turn",
      listId: turn.challengeId,
      listTitle: turn.challengeTitle,
      roundIndex: turn.roundIndex,
      daysLeft: turn.daysLeft,
    })),
    // Suggestions made for them; a planning list's ideas wait for anyone, so they don't count here.
    ...awaitingAnswer
      .filter(({ card }) => card.suggestedFor?.id === userId)
      .map(({ card }): ReminderTask => ({ kind: "answer", entryId: card.id, title: formatTitle(card.media), listTitle: card.challengeTitle })),
    ...(assigned?.current ?? []).map(
      ({ card, daysLeft }): ReminderTask => ({ kind: "due", entryId: card.id, title: formatTitle(card.media), listTitle: card.challengeTitle, daysLeft }),
    ),
  ];
}

/**
 * The daily cron (/api/cron/reminders): for everyone with a device that wants reminders, one push
 * when something new is waiting. Running twice in a day sends nothing more.
 */
export async function sendDailyReminders(): Promise<{ configured: boolean; people: number; sent: number }> {
  if (!pushConfig()) return { configured: false, people: 0, sent: 0 };
  const people = await db
    .selectDistinct({ userId: pushSubscriptions.userId, remembered: pushSettings.remindedKeys })
    .from(pushSubscriptions)
    .innerJoin(sessions, and(eq(sessions.id, pushSubscriptions.sessionId), gt(sessions.expiresAt, sql`now()`)))
    .leftJoin(pushSettings, eq(pushSettings.userId, pushSubscriptions.userId))
    .where(sql`coalesce(${pushSettings.reminders}, true)`);

  let sent = 0;
  // One person at a time: each reads like a visit to their home page.
  for (const person of people) {
    try {
      const plan = planReminder(await reminderTasks(person.userId), person.remembered ?? []);
      if (plan.message) {
        const result = await pushTo(await devicesFor([person.userId], "reminders"), plan.message, { ttl: REMINDER_TTL });
        if (result.sent > 0) sent += 1;
      }
      const now = new Date();
      await db
        .insert(pushSettings)
        .values({ userId: person.userId, remindedKeys: plan.keys, remindedAt: now })
        .onConflictDoUpdate({ target: pushSettings.userId, set: { remindedKeys: plan.keys, remindedAt: now } });
    } catch (error) {
      console.warn("[push] reminder failed for one person:", String((error as Error)?.message ?? error));
    }
  }
  return { configured: true, people: people.length, sent };
}
