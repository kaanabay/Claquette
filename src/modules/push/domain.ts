// Phone notifications (pure, no I/O): which push services Claquette sends to, how a device is named,
// and what a notification from the bell says on a phone.

import { describeNotification } from "@/modules/notifications/domain";

/** What a push carries; the service worker (public/sw.js) shows it and opens `url` when tapped. */
export type PushMessage = {
  title: string;
  body: string;
  /** A path in the app. */
  url: string;
  /** Notifications with the same tag replace each other on the device (one per list, one reminder). */
  tag: string;
};

// The push services of the browsers people use (Chrome, Samsung Internet, Opera and other Chromium
// browsers on Google's; Firefox; Safari; Edge). A subscription's address is a URL the browser hands
// over, so the server posts only to these: never to an address someone typed in.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /\.notify\.windows\.com$/,
];

/**
 * Whether `value` is the address of a known push service. `extraHosts` ("localhost:3124") lets local
 * tests stand in for one; it is never set on Vercel.
 */
export function isPushEndpoint(value: string, extraHosts: readonly string[] = []): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  if (extraHosts.includes(url.host)) return true;
  if (url.port) return false;
  return PUSH_HOSTS.some((pattern) => pattern.test(url.hostname));
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** A browser's subscription as `PushSubscription.toJSON()` gives it, checked; null when it isn't one. */
export function readSubscription(
  value: unknown,
  extraHosts: readonly string[] = [],
): { endpoint: string; p256dh: string; auth: string } | null {
  if (!value || typeof value !== "object") return null;
  const { endpoint, keys } = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof endpoint !== "string" || endpoint.length > 2048 || !isPushEndpoint(endpoint, extraHosts)) return null;
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  // A P-256 public key is 65 bytes (87 characters), the secret 16 (22 characters).
  if (typeof p256dh !== "string" || p256dh.length < 80 || p256dh.length > 100 || !BASE64URL.test(p256dh)) return null;
  if (typeof auth !== "string" || auth.length < 16 || auth.length > 32 || !BASE64URL.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

/** "Android · Chrome", "iPhone · Safari": enough to tell one's devices apart in the list. */
export function deviceLabel(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const system = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Macintosh|Mac OS X/.test(ua)
              ? "Mac"
              : /Linux/.test(ua)
                ? "Linux"
                : null;
  const browser = /Edg(A|iOS)?\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox\/|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome\/|CriOS/.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : null;
  return [system, browser].filter(Boolean).join(" · ") || "Bilinmeyen cihaz";
}

/**
 * The VAPID "subject" push services may contact about Claquette's messages: VAPID_SUBJECT, else the
 * site's own https address. Apple accepts only `mailto:` or `https:`; null when none fits.
 */
export function pickVapidSubject(candidates: readonly (string | null | undefined)[]): string | null {
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (value && (value.startsWith("mailto:") || value.startsWith("https://"))) return value;
  }
  return null;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * A bell notification as a push: the list (or group) as the title, the sentence as the body
 * ("Ayşe “Dune” ögesini bitirdi"). A list's notifications share a tag, so a busy evening leaves one
 * notification on the phone, which says how many came (see public/sw.js).
 */
export function activityMessage(input: {
  type: string;
  data: Record<string, unknown>;
  actorName: string | null;
  forViewer: boolean;
  context: string;
  href: string;
  tag: string;
}): PushMessage {
  const { actor, text } = describeNotification(input);
  return {
    title: clip(input.context, 80),
    body: clip(actor ? `${actor} ${text}` : text, 240),
    url: input.href,
    tag: input.tag,
  };
}
