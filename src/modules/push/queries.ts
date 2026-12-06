import "server-only";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { pushSettings, pushSubscriptions, sessions } from "@/db/schema";
import { todayIn } from "@/modules/challenges/domain/cadence";
import { pushConfig } from "./config";
import type { PushDevice } from "./send";

export type PushChoices = { activity: boolean; reminders: boolean };

/** What someone wants pushed; both on until they say otherwise. */
export async function getPushChoices(userId: string): Promise<PushChoices> {
  const [row] = await db
    .select({ activity: pushSettings.activity, reminders: pushSettings.reminders })
    .from(pushSettings)
    .where(eq(pushSettings.userId, userId))
    .limit(1);
  return row ?? { activity: true, reminders: true };
}

// A device counts while the session it was turned on in is alive.
const liveSession = and(eq(sessions.id, pushSubscriptions.sessionId), gt(sessions.expiresAt, sql`now()`));

/** The account page's "Telefon bildirimleri": the server's public key (null: not set up), devices and choices. */
export async function getPushPanel(userId: string) {
  const config = pushConfig();
  const [devices, choices] = await Promise.all([
    db
      .select({ id: pushSubscriptions.id, label: pushSubscriptions.label, endpoint: pushSubscriptions.endpoint, createdAt: pushSubscriptions.createdAt })
      .from(pushSubscriptions)
      .innerJoin(sessions, liveSession)
      .where(eq(pushSubscriptions.userId, userId))
      .orderBy(asc(pushSubscriptions.createdAt)),
    getPushChoices(userId),
  ]);
  return {
    publicKey: config?.publicKey ?? null,
    devices: devices.map(({ createdAt, ...device }) => ({ ...device, addedOn: todayIn("Europe/Istanbul", createdAt) })),
    choices,
  };
}

export type PushPanel = Awaited<ReturnType<typeof getPushPanel>>;

/** The live devices of these people that want this kind of push, with whose they are. */
export async function devicesFor(userIds: readonly string[], kind: keyof PushChoices): Promise<(PushDevice & { userId: string })[]> {
  if (userIds.length === 0) return [];
  const wants = kind === "activity" ? pushSettings.activity : pushSettings.reminders;
  return db
    .select({
      id: pushSubscriptions.id,
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .innerJoin(sessions, liveSession)
    .leftJoin(pushSettings, eq(pushSettings.userId, pushSubscriptions.userId))
    .where(and(inArray(pushSubscriptions.userId, [...userIds]), sql`coalesce(${wants}, true)`));
}
