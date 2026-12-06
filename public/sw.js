// Claquette's service worker: it shows phone notifications (Web Push) and opens their page when one is
// tapped. It has no fetch handler, so pages and data always come from the network, never a cache.
// The messages come from src/modules/push (title, body, url, tag).

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(show(message));
});

// Notifications with the same tag (one list, the daily reminder) replace each other; the newest one
// says how many came since the phone last showed them.
async function show(message) {
  const tag = typeof message.tag === "string" && message.tag ? message.tag : undefined;
  let count = 1;
  if (tag) {
    const open = await self.registration.getNotifications({ tag });
    for (const notification of open) count += Number(notification.data?.count) || 1;
  }
  const body = typeof message.body === "string" ? message.body : "";
  await self.registration.showNotification(typeof message.title === "string" && message.title ? message.title : "Claquette", {
    body: count > 1 && tag !== "reminder" ? `${body}\n+${count - 1} bildirim daha` : body,
    tag,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    lang: "tr",
    data: { url: typeof message.url === "string" ? message.url : "/", count: tag === "reminder" ? 1 : count },
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin);
  // Only the app's own pages.
  if (url.origin !== self.location.origin) return;
  event.waitUntil(open(url.href));
});

async function open(href) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of windows) {
    if (new URL(client.url).origin !== self.location.origin) continue;
    try {
      await client.focus();
      await client.navigate(href);
      return;
    } catch {
      // A window this worker doesn't control can't be sent elsewhere: open a new one.
    }
  }
  await self.clients.openWindow(href);
}
