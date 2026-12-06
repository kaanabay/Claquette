import { describe, expect, it } from "vitest";
import { activityMessage, deviceLabel, isPushEndpoint, pickVapidSubject, readSubscription } from "./domain";

const P256DH = `B${"A".repeat(86)}`;
const AUTH = "abcdefghijklmnopqrstuv";

describe("push endpoints", () => {
  it("accepts the browsers' push services", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc:def")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/gAAA")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/QK7b")).toBe(true);
    expect(isPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=BQYAAA")).toBe(true);
  });

  it("refuses anything else", () => {
    expect(isPushEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com.evil.example/x")).toBe(false);
    expect(isPushEndpoint("https://evilpush.apple.com.example/x")).toBe(false);
    expect(isPushEndpoint("https://notify.windows.com.example/x")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com:8443/fcm/send/abc")).toBe(false);
    expect(isPushEndpoint("https://user:pass@fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isPushEndpoint("https://169.254.169.254/latest")).toBe(false);
    expect(isPushEndpoint("https://localhost:3124/push/1")).toBe(false);
    expect(isPushEndpoint("not a url")).toBe(false);
  });

  it("lets a local test stand in for a service", () => {
    expect(isPushEndpoint("https://localhost:3124/push/1", ["localhost:3124"])).toBe(true);
    expect(isPushEndpoint("https://localhost:3125/push/1", ["localhost:3124"])).toBe(false);
  });
});

describe("subscriptions", () => {
  const valid = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", expirationTime: null, keys: { p256dh: P256DH, auth: AUTH } };

  it("reads what the browser gives", () => {
    expect(readSubscription(valid)).toEqual({ endpoint: valid.endpoint, p256dh: P256DH, auth: AUTH });
  });

  it("refuses broken or foreign ones", () => {
    expect(readSubscription(null)).toBeNull();
    expect(readSubscription({ ...valid, endpoint: "https://example.com/push" })).toBeNull();
    expect(readSubscription({ ...valid, keys: { p256dh: "short", auth: AUTH } })).toBeNull();
    expect(readSubscription({ ...valid, keys: { p256dh: P256DH, auth: "has spaces in it!!" } })).toBeNull();
    expect(readSubscription({ ...valid, keys: undefined })).toBeNull();
    expect(readSubscription({ ...valid, endpoint: `https://fcm.googleapis.com/${"a".repeat(2100)}` })).toBeNull();
  });
});

describe("device labels", () => {
  it("names the system and the browser", () => {
    expect(
      deviceLabel("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"),
    ).toBe("Android · Chrome");
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("iPhone · Safari");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")).toBe(
      "iPhone",
    );
    expect(
      deviceLabel(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
      ),
    ).toBe("Windows · Edge");
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 14.1; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe("Mac · Firefox");
    expect(
      deviceLabel(
        "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe("Android · Samsung Internet");
  });

  it("says so when it can't tell", () => {
    expect(deviceLabel(null)).toBe("Bilinmeyen cihaz");
    expect(deviceLabel("curl/8.0")).toBe("Bilinmeyen cihaz");
  });
});

describe("VAPID subject", () => {
  it("takes the first mailto: or https: address", () => {
    expect(pickVapidSubject([undefined, "http://localhost:3000", "https://claquette.vercel.app"])).toBe("https://claquette.vercel.app");
    expect(pickVapidSubject([" mailto:admin@example.com ", "https://claquette.vercel.app"])).toBe("mailto:admin@example.com");
    expect(pickVapidSubject([null, "http://localhost:3000"])).toBeNull();
  });
});

describe("activity messages", () => {
  it("puts the list in the title and the sentence in the body", () => {
    expect(
      activityMessage({
        type: "progress.updated",
        data: { title: "Dune", status: "completed" },
        actorName: "Ayşe Yılmaz",
        forViewer: false,
        context: "Haftanın filmi",
        href: "/entries/e1",
        tag: "list:c1",
      }),
    ).toEqual({ title: "Haftanın filmi", body: "Ayşe “Dune” ögesini bitirdi", url: "/entries/e1", tag: "list:c1" });
  });

  it("speaks to the viewer about a suggestion for them", () => {
    const message = activityMessage({
      type: "entry.suggested",
      data: { title: "Inception" },
      actorName: "Mehmet",
      forViewer: true,
      context: "Film gecesi",
      href: "/entries/e2",
      tag: "list:c2",
    });
    expect(message.body).toBe("Mehmet sana “Inception” önerdi");
  });

  it("keeps long texts short", () => {
    const message = activityMessage({
      type: "note.added",
      data: { title: "x".repeat(400) },
      actorName: null,
      forViewer: false,
      context: "y".repeat(120),
      href: "/",
      tag: "group:g",
    });
    expect(message.title).toHaveLength(80);
    expect(message.body.length).toBeLessThanOrEqual(240);
    expect(message.body.endsWith("…")).toBe(true);
  });
});
