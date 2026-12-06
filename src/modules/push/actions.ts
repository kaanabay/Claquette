"use server";

import { and, count, eq, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { pushSettings, pushSubscriptions } from "@/db/schema";
import type { ActionState } from "@/lib/action-state";
import { getCurrentSessionId, requireUser } from "@/modules/auth/session";
import { pushConfig } from "./config";
import { deviceLabel, readSubscription } from "./domain";
import { pushTo } from "./send";

const MAX_DEVICES = 20;

/** "Bu cihazda aç": keeps the browser's subscription, tied to this session (signing out ends it). */
export async function savePushSubscriptionAction(subscription: unknown): Promise<ActionState> {
  const user = await requireUser();
  const config = pushConfig();
  if (!config) return { error: "Telefon bildirimleri bu sunucuda henüz açılmadı." };
  const parsed = readSubscription(subscription, config.extraHosts);
  if (!parsed) return { error: "Bu tarayıcının bildirim adresi tanınmadı." };
  const sessionId = await getCurrentSessionId();
  if (!sessionId) return { error: "Oturumun kapanmış; yeniden giriş yap." };
  const [{ devices }] = await db.select({ devices: count() }).from(pushSubscriptions).where(and(eq(pushSubscriptions.userId, user.id), ne(pushSubscriptions.endpoint, parsed.endpoint)));
  if (devices >= MAX_DEVICES) return { error: `En çok ${MAX_DEVICES} cihazda açık olabilir; listeden birini kaldır.` };
  const label = deviceLabel((await headers()).get("user-agent"));
  // The same browser turned on again (or by someone else signing in on it) moves to this session.
  await db
    .insert(pushSubscriptions)
    .values({ userId: user.id, sessionId, label, ...parsed })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId: user.id, sessionId, label, p256dh: parsed.p256dh, auth: parsed.auth, createdAt: new Date() } });
  refresh();
  return { success: "Bu cihazda bildirimler açıldı." };
}

/** "Bu cihazda kapat" (the browser's own address) or "Kaldır" on a device of the list (its id). */
export async function removePushDeviceAction(device: { id: string } | { endpoint: string }): Promise<ActionState> {
  const user = await requireUser();
  const which =
    "id" in device
      ? z.uuid().safeParse(device.id).success
        ? eq(pushSubscriptions.id, device.id)
        : null
      : typeof device.endpoint === "string"
        ? eq(pushSubscriptions.endpoint, device.endpoint)
        : null;
  if (!which) return { error: "Cihaz bulunamadı." };
  await db.delete(pushSubscriptions).where(and(which, eq(pushSubscriptions.userId, user.id)));
  refresh();
  return { success: "id" in device ? "Cihaz kaldırıldı; artık ona bildirim gitmeyecek." : "Bu cihazda bildirimler kapandı." };
}

/** "Deneme bildirimi gönder": one message to this browser, to see it arrive. */
export async function sendTestPushAction(endpoint: string): Promise<ActionState> {
  const user = await requireUser();
  if (typeof endpoint !== "string") return { error: "Cihaz bulunamadı." };
  const [device] = await db
    .select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, user.id)))
    .limit(1);
  if (!device) return { error: "Bu cihazda bildirimler kapalı; önce aç." };
  const { sent } = await pushTo(
    [device],
    { title: "Deneme bildirimi", body: "Claquette'in bildirimleri bu cihaza geliyor.", url: "/account#push", tag: "test" },
    { ttl: 300, urgency: "high" },
  );
  refresh();
  return sent > 0
    ? { success: "Deneme bildirimi gönderildi; birkaç saniye içinde gelmeli." }
    : { error: "Bildirim servisi kabul etmedi. Bu cihazda bildirimleri kapatıp yeniden aç." };
}

/** What to push: the bell's notifications, the daily reminder, or both. */
export async function savePushChoicesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const choices = { activity: formData.get("activity") === "on", reminders: formData.get("reminders") === "on" };
  await db.insert(pushSettings).values({ userId: user.id, ...choices }).onConflictDoUpdate({ target: pushSettings.userId, set: choices });
  refresh();
  return {
    success:
      choices.activity || choices.reminders
        ? "Kaydedildi."
        : "Kaydedildi. İkisini de kapattın; cihazların kayıtlı kalır ama bildirim gitmez.",
  };
}
