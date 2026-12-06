"use client";

import { Bell, BellOff, Check, Send, Smartphone, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { toast } from "@/components/ui/toaster";
import type { ActionState } from "@/lib/action-state";
import { formatDate } from "@/lib/dates";
import { removePushDeviceAction, savePushChoicesAction, savePushSubscriptionAction, sendTestPushAction } from "../actions";
import { base64UrlToBytes, sameKey } from "../keys";
import type { PushPanel } from "../queries";

type ThisDevice =
  | { kind: "checking" }
  /** No Web Push here; on an iPhone outside the home screen, it comes once added there. */
  | { kind: "unsupported"; homeScreenFirst: boolean }
  | { kind: "denied" }
  | { kind: "off" }
  | { kind: "on"; endpoint: string };

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

async function readThisDevice(known: readonly string[]): Promise<ThisDevice> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { kind: "unsupported", homeScreenFirst: isIos() && !isStandalone() };
  }
  if (Notification.permission === "denied") return { kind: "denied" };
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  return subscription && known.includes(subscription.endpoint) ? { kind: "on", endpoint: subscription.endpoint } : { kind: "off" };
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker?.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function announce(result: ActionState) {
  if (result?.error) toast(result.error, { isError: true });
  else if (result?.success) toast(result.success);
}

/**
 * "Telefon bildirimleri" on the account page: turn them on for this browser (it registers public/sw.js
 * and asks the browser's push service for an address), send a test, choose what comes, and see the
 * devices that get them.
 */
export function PushSettings({ panel }: { panel: PushPanel }) {
  const [device, setDevice] = useState<ThisDevice>({ kind: "checking" });
  const [busy, setBusy] = useState(false);
  const known = panel.devices.map((item) => item.endpoint);
  const knownKey = known.join(" ");

  useEffect(() => {
    let live = true;
    readThisDevice(knownKey ? knownKey.split(" ") : [])
      .catch((): ThisDevice => ({ kind: "off" }))
      .then((state) => {
        if (live) setDevice(state);
      });
    return () => {
      live = false;
    };
  }, [knownKey]);

  if (!panel.publicKey) {
    return <p className="text-sm text-muted-foreground">Telefon bildirimleri bu sunucuda henüz açılmadı.</p>;
  }
  const publicKey = panel.publicKey;

  async function enable() {
    setBusy(true);
    try {
      // Asked first, straight from the tap: Safari allows the question only then.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        if (permission === "denied") setDevice({ kind: "denied" });
        toast("Bildirim izni verilmedi.", { isError: true });
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (subscription && !sameKey(subscription.options.applicationServerKey, publicKey)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) });
      const result = await savePushSubscriptionAction(subscription.toJSON());
      announce(result);
      if (result?.success) setDevice({ kind: "on", endpoint: subscription.endpoint });
    } catch {
      toast("Bildirimler açılamadı; tarayıcının bildirim ayarlarına bak.", { isError: true });
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const subscription = await currentSubscription();
      if (subscription) {
        announce(await removePushDeviceAction({ endpoint: subscription.endpoint }));
        await subscription.unsubscribe();
      }
      setDevice({ kind: "off" });
    } catch {
      toast("Kapatılamadı; biraz sonra yeniden dene.", { isError: true });
    } finally {
      setBusy(false);
    }
  }

  async function test(endpoint: string) {
    setBusy(true);
    try {
      announce(await sendTestPushAction(endpoint));
    } catch {
      toast("Gönderilemedi; biraz sonra yeniden dene.", { isError: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string, endpoint: string) {
    setBusy(true);
    try {
      announce(await removePushDeviceAction({ id }));
      if (device.kind === "on" && device.endpoint === endpoint) {
        await (await currentSubscription())?.unsubscribe();
        setDevice({ kind: "off" });
      }
    } catch {
      toast("Kaldırılamadı; biraz sonra yeniden dene.", { isError: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5 text-sm">
      <ThisDeviceState device={device} busy={busy} onEnable={enable} onDisable={disable} onTest={test} />

      {panel.devices.length > 0 ? (
        <>
          <ActionForm action={savePushChoicesAction} className="flex flex-col gap-3">
            <p className="font-medium">Ne gelsin?</p>
            <label className="flex items-start gap-2.5">
              <Checkbox name="activity" defaultChecked={panel.choices.activity} className="mt-0.5" />
              <span>
                <span className="block font-medium">Zildeki bildirimler</span>
                <span className="block text-xs text-muted-foreground">Gruplarında ve listelerinde başkalarının yaptıkları, zile düştüğü anda.</span>
              </span>
            </label>
            <label className="flex items-start gap-2.5">
              <Checkbox name="reminders" defaultChecked={panel.choices.reminders} className="mt-0.5" />
              <span>
                <span className="block font-medium">Günlük hatırlatma</span>
                <span className="block text-xs text-muted-foreground">
                  Sabahları, yeni bir şey varsa: öneri sırası sende, bir öneri cevabını bekliyor ya da bir turun bitmesine iki gün kaldı.
                </span>
              </span>
            </label>
            <SubmitButton variant="outline" size="sm" className="self-start">
              <Check /> Kaydet
            </SubmitButton>
          </ActionForm>

          <div className="flex flex-col gap-2">
            <p className="font-medium">Bildirim alan cihazlar</p>
            <ul className="flex flex-col divide-y rounded-lg border">
              {panel.devices.map((item) => (
                <li key={item.id} className="flex items-center gap-3 px-3 py-2">
                  <Smartphone className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.label}</span>
                      {device.kind === "on" && device.endpoint === item.endpoint ? <Badge>Bu cihaz</Badge> : null}
                    </span>
                    <span className="block text-xs text-muted-foreground">{formatDate(item.addedOn)} tarihinde açıldı</span>
                  </span>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => remove(item.id, item.endpoint)} aria-label={`${item.label}: kaldır`}>
                    <X /> Kaldır
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}

      <HomeScreenHint />
    </div>
  );
}

function ThisDeviceState({
  device,
  busy,
  onEnable,
  onDisable,
  onTest,
}: {
  device: ThisDevice;
  busy: boolean;
  onEnable: () => void;
  onDisable: () => void;
  onTest: (endpoint: string) => void;
}) {
  switch (device.kind) {
    case "checking":
      return <p className="text-muted-foreground">Bu cihaza bakılıyor…</p>;
    case "unsupported":
      return device.homeScreenFirst ? (
        <p className="text-muted-foreground">
          iPhone ve iPad&apos;de bildirimler yalnız ana ekrana eklenen uygulamaya gelir. Safari&apos;de Paylaş düğmesine dokunup “Ana Ekrana
          Ekle”yi seç, sonra Claquette&apos;i ana ekrandaki simgesinden açıp buraya dön.
        </p>
      ) : (
        <p className="text-muted-foreground">Bu tarayıcı bildirimleri desteklemiyor.</p>
      );
    case "denied":
      return (
        <p className="text-muted-foreground">
          Bu tarayıcıda Claquette&apos;in bildirim izni kapalı. Tarayıcının site ayarlarından bildirimlere izin ver, sonra sayfayı yenile.
        </p>
      );
    case "off":
      return (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground">Bu cihazda bildirimler kapalı.</p>
          <Button className="self-start" disabled={busy} onClick={onEnable}>
            <Bell /> Bu cihazda bildirimleri aç
          </Button>
        </div>
      );
    case "on":
      return (
        <div className="flex flex-col gap-2">
          <p>Bu cihazda bildirimler açık.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => onTest(device.endpoint)}>
              <Send /> Deneme bildirimi gönder
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={onDisable}>
              <BellOff /> Bu cihazda kapat
            </Button>
          </div>
        </div>
      );
  }
}

/** Outside the home screen, how to put Claquette there. */
function HomeScreenHint() {
  const [hint, setHint] = useState<"ios" | "other" | null>(null);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => {
      if (live) setHint(isStandalone() ? null : isIos() ? "ios" : "other");
    });
    return () => {
      live = false;
    };
  }, []);
  if (!hint) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {hint === "ios"
        ? "Uygulama gibi açmak için: Safari'de Paylaş → “Ana Ekrana Ekle”."
        : "Uygulama gibi açmak için tarayıcının menüsünden “Ana ekrana ekle”yi ya da “Uygulamayı yükle”yi seç."}
    </p>
  );
}
