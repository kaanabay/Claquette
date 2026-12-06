import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { pushConfig } from "./config";
import { isPushEndpoint, type PushMessage } from "./domain";

export type PushDevice = { id: string; endpoint: string; p256dh: string; auth: string };

/**
 * Sends one message to some devices through their push services, encrypted for each browser. A device
 * its service no longer knows (404, 410: the browser dropped the subscription) is forgotten. Never
 * throws: a failing service only means that device misses this message.
 */
export async function pushTo(
  devices: readonly PushDevice[],
  message: PushMessage,
  options: { ttl: number; urgency?: "low" | "normal" | "high" },
): Promise<{ sent: number; failed: number }> {
  const config = pushConfig();
  if (!config || devices.length === 0) return { sent: 0, failed: 0 };
  // Loaded only when something is sent: every service that logs an activity imports this module.
  const { sendNotification, WebPushError } = await import("web-push");
  const payload = JSON.stringify(message);
  const gone: string[] = [];
  const results = await Promise.all(
    devices.map(async (device) => {
      if (!isPushEndpoint(device.endpoint, config.extraHosts)) return false;
      try {
        await sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, {
          TTL: options.ttl,
          urgency: options.urgency ?? "normal",
          timeout: 10_000,
          vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
        });
        return true;
      } catch (error) {
        if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) gone.push(device.id);
        // The address itself stays out of the log: it is what lets anyone message that browser.
        else console.warn("[push] not delivered:", error instanceof WebPushError ? `status ${error.statusCode}` : String((error as Error)?.message ?? error));
        return false;
      }
    }),
  );
  if (gone.length > 0) {
    await db
      .delete(pushSubscriptions)
      .where(inArray(pushSubscriptions.id, gone))
      .catch((error: unknown) => console.warn("[push] could not forget a device:", String((error as Error)?.message ?? error)));
  }
  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent };
}
