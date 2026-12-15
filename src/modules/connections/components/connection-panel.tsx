"use client";

import { RefreshCw, Unlink } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Label } from "@/components/ui/fields";
import { toast } from "@/components/ui/toaster";
import { useFieldId } from "@/components/ui/use-field-id";
import { formatShortDate } from "@/lib/short-date";
import { ConflictChoice, type ConflictPolicy } from "@/modules/imports/components/import-choices";
import { connectLetterboxdAction, disconnectAction, setConnectionMediaAction, setConnectionPrivacyAction, syncNowAction } from "../actions";
import { PROVIDER_AT, PROVIDER_LABEL, type Provider } from "../domain";
import type { ConnectionView } from "../queries";
import { TRAKT_MEDIA } from "../trakt";

type Conflicts = { key: string; title: string; lines: string[] }[];

const TIME = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

/** Letterboxd's username field, until it is connected. */
export function ConnectLetterboxd() {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fid = useFieldId();

  const connect = () =>
    startTransition(async () => {
      setError(null);
      const result = await connectLetterboxdAction(value);
      if ("error" in result) setError(result.error);
      else toast(result.notice);
    });

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        connect();
      }}
    >
      <Label htmlFor={fid("username")}>Letterboxd kullanıcı adın</Label>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">letterboxd.com/</span>
        <Input
          id={fid("username")}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="w-40"
          aria-describedby={error ? fid("error") : undefined}
        />
        <Button type="submit" disabled={pending || value.trim() === ""}>
          Bağla
        </Button>
      </div>
      {error ? (
        <p id={fid("error")} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Profilinin herkese açık RSS akışı okunur (letterboxd.com/ad/rss/); şifre ya da izin istenmez. Akış son kayıtlarını tutar: filmler, günleri,
        puanların, “Yeniden” işaretleri ve incelemelerin.
      </p>
    </form>
  );
}

/** A connected site: since when, the last sync, "Şimdi eşitle" (with the conflicts to pick), privacy, disconnect. */
export function ConnectionPanel({ connection }: { connection: ConnectionView }) {
  const provider: Provider = connection.provider;
  const [pending, startTransition] = useTransition();
  const [conflicts, setConflicts] = useState<Conflicts | null>(null);
  const [policy, setPolicy] = useState<ConflictPolicy>("source");
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const [isPrivate, setPrivate] = useState(connection.isPrivate);
  const [media, setMedia] = useState(connection.mediaTypes);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sync = (keep?: string[]) =>
    startTransition(async () => {
      setError(null);
      const result = await syncNowAction({ provider, keep });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      if ("conflicts" in result) {
        setConflicts(result.conflicts);
        setPolicy("source");
        setFlipped(new Set());
        return;
      }
      setConflicts(null);
      toast(result.notice);
    });

  const keepOf = (key: string) => (policy === "keep") !== flipped.has(key);

  const savePrivacy = (next: boolean) => {
    setPrivate(next);
    startTransition(async () => {
      const result = await setConnectionPrivacyAction(provider, next);
      if ("error" in result) {
        setPrivate(!next);
        setError(result.error);
      }
    });
  };

  const saveMedia = (value: string, on: boolean) => {
    const next = TRAKT_MEDIA.map((option) => option.value).filter((option) => (option === value ? on : media.includes(option)));
    if (next.length === 0) return;
    const before = media;
    setMedia(next);
    startTransition(async () => {
      const result = await setConnectionMediaAction(provider, next);
      if ("error" in result) {
        setMedia(before);
        setError(result.error);
      }
    });
  };

  const leave = () =>
    startTransition(async () => {
      const result = await disconnectAction(provider);
      if ("error" in result) setError(result.error);
      else toast(result.notice);
      setLeaving(false);
    });

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-col gap-1">
        <p>
          <span className="font-medium wrap-anywhere">{connection.handle}</span>
          <span className="text-muted-foreground">{` · ${formatShortDate(connection.since)} tarihinden beri bağlı`}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {connection.syncedAt ? `Son eşitleme: ${TIME.format(connection.syncedAt)}.` : "Henüz eşitlenmedi."}
          {` Uygulamayı açtığında (en çok on beş dakikada bir) ve her sabah kendiliğinden eşitlenir.`}
        </p>
        {connection.error ? <p className="text-destructive">{connection.error}</p> : null}
      </div>

      {connection.pending > 0 && conflicts === null ? (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          {`${connection.pending} kayıt seni bekliyor: ${PROVIDER_AT[provider]} da var, Claquette'te de, ama günü, puanı ya da notu farklı. “Şimdi eşitle” deyip hangisinin geçerli olacağını seç.`}
        </p>
      ) : null}

      {conflicts ? (
        <div className="flex flex-col gap-3">
          <ConflictChoice conflicts={conflicts} at={`${PROVIDER_AT[provider]}ki`} policy={policy} flipped={flipped} onPolicy={setPolicy} onFlipped={setFlipped} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => sync(conflicts.filter((conflict) => keepOf(conflict.key)).map((conflict) => conflict.key))} disabled={pending}>
              Eşitle
            </Button>
            <Button variant="outline" onClick={() => setConflicts(null)} disabled={pending}>
              Vazgeç
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button onClick={() => sync()} disabled={pending}>
            <RefreshCw /> Şimdi eşitle
          </Button>
        </div>
      )}

      {provider === "trakt" ? (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 font-medium">Neler gelsin?</legend>
          {TRAKT_MEDIA.map((option) => (
            <label key={option.value} className="flex items-center gap-2.5">
              <Checkbox
                checked={media.includes(option.value)}
                disabled={pending || (media.length === 1 && media.includes(option.value))}
                onChange={(event) => saveMedia(option.value, event.currentTarget.checked)}
              />
              {option.label}
            </label>
          ))}
          <span className="text-xs text-muted-foreground">Diziler sezon sezon gelir: bir sezon, bütün bölümlerini izlediğin gün günlüğe yazılır.</span>
        </fieldset>
      ) : null}

      <label className="flex items-start gap-2.5">
        <Checkbox className="mt-0.5" checked={isPrivate} onChange={(event) => savePrivacy(event.currentTarget.checked)} disabled={pending} />
        <span>
          <span className="block font-medium">Gelenleri yalnız ben göreyim</span>
          <span className="block text-xs text-muted-foreground">İşaretlemezsen günlüğe elle eklediklerin gibi gruplarındaki kişiler de görür.</span>
        </span>
      </label>

      {error ? <p className="text-destructive">{error}</p> : null}

      {leaving ? (
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <p>{`${PROVIDER_LABEL[provider]} bağlantısı kaldırılsın mı? Getirdikleri günlüğünde kalır; yeniden bağlarsan yalnız o andan sonrası gelir.`}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" size="sm" onClick={leave} disabled={pending}>
              Kaldır
            </Button>
            <Button variant="outline" size="sm" onClick={() => setLeaving(false)} disabled={pending}>
              Vazgeç
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setLeaving(true)}>
            <Unlink /> Bağlantıyı kaldır
          </Button>
        </div>
      )}
    </div>
  );
}
