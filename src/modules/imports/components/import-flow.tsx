"use client";

import { FileUp, Loader2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Label } from "@/components/ui/fields";
import { toast } from "@/components/ui/toaster";
import { useFieldId } from "@/components/ui/use-field-id";
import { applyImportAction, applyImportListAction, finishImportAction, matchImportAction, previewImportAction, startImportAction, undoImportAction } from "../actions";
import { readUpload, UploadError, type Upload } from "../archive";
import { batches, SOURCE_AT, SOURCE_LABEL, summarize, titlesToMatch, type ImportList, type ImportSource, type ImportTitle } from "../domain";
import type { MatchResult } from "../match";
import type { ImportPreview } from "../service";
import { PARTIAL_LIST, seasonTitle, traktTitles } from "../trakt";
import { CatchUpPicker, ConflictChoice, type ConflictPolicy } from "./import-choices";
import { ImportReview } from "./import-review";

type Phase = "pick" | "summary" | "matching" | "review" | "preview" | "writing" | "done";

type Outcome = { importId: string; added: number; updated: number; listItems: number; failed: number; full: number; removed: number; finished: number; kept: boolean };

const NOUN = { letterboxd: "film", goodreads: "kitap", trakt: "başlık" } as const;

/** Who wins a conflict unless the person says otherwise: the export, but Claquette's against Trakt (people mostly log films elsewhere). */
const DEFAULT_POLICY: Record<ImportSource, ConflictPolicy> = { letterboxd: "source", goodreads: "source", trakt: "keep" };

const matched = (results: ReadonlyMap<string, MatchResult>, key: string) => results.get(key)?.status === "matched";

/** A title as the server takes it: the marked-at time stays in the browser; `keep` when asked. */
const toApply = (title: ImportTitle, keep?: (key: string) => boolean) => ({
  key: title.key,
  watches: title.watches.map(({ key, day, rating, rewatch, note }) => ({ key, day, rating, rewatch, note, ...(keep ? { keep: keep(key) } : {}) })),
});

function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex flex-col gap-2" role="status" aria-live="polite">
      <p className="flex items-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin text-primary" aria-hidden /> {label} ({done} / {total})
      </p>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">Sayfayı açık tut. Kapanırsa aynı dosyayı yeniden yükle: kaldığı yerden sürer.</p>
    </div>
  );
}

/**
 * The import, step by step: pick the export file (read here, in the browser), see what it holds and
 * which lists to bring, find its titles in the catalog, settle the ones it wasn't sure of, see what
 * will change, write. Each step sends small batches; what was found is remembered on the server, so
 * the same file again picks up where it stopped.
 */
export function ImportFlow() {
  const fid = useFieldId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>("pick");
  const [file, setFile] = useState<Upload | null>(null);
  const [reading, setReading] = useState(false);
  const [lists, setLists] = useState<Set<string>>(new Set());
  const [isPrivate, setPrivate] = useState(false);
  const [results, setResults] = useState<Map<string, MatchResult>>(new Map());
  const [progress, setProgress] = useState({ done: 0, total: 0, label: "" });
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Trakt: which media to bring, the catch-up watches whose day to keep, whether half-watched seasons go to a list.
  const [kinds, setKinds] = useState({ movies: true, series: true });
  const [useDay, setUseDay] = useState<Set<string>>(new Set());
  const [partialList, setPartialList] = useState(false);
  const [policy, setPolicy] = useState<ConflictPolicy>("source");
  const [flipped, setFlipped] = useState<Set<string>>(new Set());

  const reset = () => {
    setPhase("pick");
    setFile(null);
    setResults(new Map());
    setPreview(null);
    setOutcome(null);
    setProblem(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const picked = [...(event.target.files ?? [])];
    if (picked.length === 0) return;
    setReading(true);
    try {
      const read = await readUpload(picked);
      setFile(read);
      setLists(new Set(read.lists.filter((list) => list.suggested).map((list) => list.key)));
      setResults(new Map());
      setKinds({ movies: true, series: true });
      setUseDay(new Set());
      setPartialList(false);
      setPolicy(DEFAULT_POLICY[read.source]);
      setFlipped(new Set());
      setPhase("summary");
    } catch (error) {
      toast(error instanceof UploadError ? error.message : "Dosya okunamadı.", { isError: true });
      event.target.value = "";
    } finally {
      setReading(false);
    }
  }

  /** What a Trakt file brings with the person's picks, once its seasons are found. */
  const traktPlan = (current: Upload) =>
    traktTitles(current, (key) => (matched(results, key) ? (results.get(key)!.choice?.episodes ?? null) : undefined), { ...kinds, useDay });

  /** The titles to look up: a Trakt file's films and seasons as the person picked them. */
  const toMatch = (current: Upload): ImportTitle[] =>
    current.source === "trakt"
      ? [...(kinds.movies ? current.titles : []), ...(kinds.series ? (current.seasons ?? []).map(seasonTitle) : [])]
      : titlesToMatch(current, lists);

  /** The titles to write: found, with watches. */
  const toWrite = (current: Upload): ImportTitle[] =>
    (current.source === "trakt" ? traktPlan(current).titles : current.titles).filter((title) => title.watches.length > 0 && matched(results, title.key));

  /** The lists to write: those picked, and a Trakt file's half-watched seasons when asked. */
  const listsToWrite = (current: Upload): ImportList[] => {
    if (current.source !== "trakt") return current.lists.filter((list) => lists.has(list.key));
    const partial = traktPlan(current).partial;
    return partialList && partial.length > 0 ? [{ ...PARTIAL_LIST, items: partial.map((title) => ({ titleKey: title.key, note: null })), suggested: false }] : [];
  };

  const keepOf = (key: string) => (policy === "keep") !== flipped.has(key);

  async function match(current: Upload) {
    const wanted = toMatch(current);
    const known = new Map(results);
    const todo = wanted.filter((title) => !known.has(title.key));
    setProblem(null);
    setPhase("matching");
    setProgress({ done: wanted.length - todo.length, total: wanted.length, label: "Başlıklar aranıyor" });
    for (const batch of batches(todo, current.source === "goodreads" ? 8 : 25)) {
      const response = await matchImportAction({
        source: current.source,
        titles: batch.map(({ key, mediaType, title, year, creators, isbns, tmdb, season }) => ({
          key,
          mediaType,
          title,
          year,
          creators: creators.slice(0, 10),
          isbns: isbns.slice(0, 2),
          tmdb: tmdb ?? null,
          season: season ?? null,
        })),
      });
      if ("error" in response) {
        setResults(new Map(known));
        setProblem(response.error);
        return;
      }
      for (const result of response.results) known.set(result.key, result);
      setResults(new Map(known));
      setProgress((value) => ({ ...value, done: value.done + batch.length }));
    }
    setPhase("review");
  }

  async function runPreview(current: Upload) {
    setProblem(null);
    setPhase("preview");
    setFlipped(new Set());
    const titles = toWrite(current);
    const total: ImportPreview = { added: 0, updated: 0, skipped: 0, dismissed: 0, changes: [], conflicts: [], leaving: 0, leavingLists: [], finishing: 0, finishingLists: [] };
    setPreview(null);
    for (const batch of batches(titles.map((title) => toApply(title)), 40)) {
      const response = await previewImportAction({ source: current.source, titles: batch });
      if ("error" in response) {
        setProblem(response.error);
        return;
      }
      total.added += response.preview.added;
      total.updated += response.preview.updated;
      total.dismissed += response.preview.dismissed;
      total.changes.push(...response.preview.changes);
      total.conflicts.push(...response.preview.conflicts);
      total.leaving += response.preview.leaving;
      total.leavingLists = [...new Set([...total.leavingLists, ...response.preview.leavingLists])];
      total.finishing += response.preview.finishing;
      total.finishingLists = [...new Set([...total.finishingLists, ...response.preview.finishingLists])];
    }
    const brought = toMatch(current).filter((title) => title.watches.length > 0 || title.mediaType === "tv");
    const skipped = brought.filter((title) => !matched(results, title.key)).length;
    setPreview({ ...total, skipped });
  }

  async function write(current: Upload) {
    setProblem(null);
    setPhase("writing");
    const started = await startImportAction(current.source);
    if ("error" in started) {
      setProblem(started.error);
      return;
    }
    const titles = toWrite(current);
    const chosen = listsToWrite(current);
    const listItems = chosen.flatMap((list) => list.items.filter((item) => matched(results, item.titleKey)).map((item) => ({ list, item })));
    const done = { importId: started.importId, added: 0, updated: 0, listItems: 0, failed: 0, full: 0, removed: 0, finished: 0 };
    setProgress({ done: 0, total: titles.length + listItems.length, label: "Yazılıyor" });
    for (const batch of batches(titles.map((title) => toApply(title, keepOf)), 20)) {
      const response = await applyImportAction({ importId: started.importId, isPrivate, titles: batch });
      if ("error" in response) {
        setProblem(response.error);
        return;
      }
      done.added += response.result.added;
      done.updated += response.result.updated;
      done.removed += response.result.removed;
      done.finished += response.result.finished;
      done.failed += response.result.failed.length;
      setProgress((value) => ({ ...value, done: value.done + batch.length }));
    }
    for (const list of chosen) {
      const items = list.items.filter((item) => matched(results, item.titleKey));
      for (const batch of batches(items, 50)) {
        const response = await applyImportListAction({ importId: started.importId, list: { key: list.key, title: list.title, description: list.description }, items: batch });
        if ("error" in response) {
          setProblem(response.error);
          return;
        }
        done.listItems += response.result.added;
        done.full += response.result.full;
        done.failed += response.result.failed.length;
        setProgress((value) => ({ ...value, done: value.done + batch.length }));
      }
    }
    const finished = await finishImportAction(started.importId);
    if ("error" in finished) {
      setProblem(finished.error);
      return;
    }
    setOutcome({ ...done, kept: finished.kept });
    setPhase("done");
  }

  async function undo(importId: string) {
    const response = await undoImportAction(importId);
    if ("error" in response) toast(response.error, { isError: true });
    else {
      toast(response.notice);
      reset();
    }
  }

  const retry = () => {
    if (!file) return;
    if (phase === "matching") void match(file);
    else if (phase === "preview") void runPreview(file);
    else if (phase === "writing") void write(file);
  };

  if (phase === "pick" || !file) {
    return (
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div className="rounded-lg border p-4 text-sm">
            <p className="font-medium">Letterboxd</p>
            <p className="mt-1 text-muted-foreground">
              Sitede Settings → Data → <span className="font-medium text-foreground">Export your data</span>. İnen ZIP dosyasını açmadan seç.
            </p>
          </div>
          <div className="rounded-lg border p-4 text-sm">
            <p className="font-medium">Goodreads</p>
            <p className="mt-1 text-muted-foreground">
              Masaüstü sitede My Books → Import and export → <span className="font-medium text-foreground">Export Library</span>. İnen CSV dosyasını seç.
            </p>
          </div>
          <div className="rounded-lg border p-4 text-sm">
            <p className="font-medium">Trakt</p>
            <p className="mt-1 text-muted-foreground">
              Sitede Settings → <span className="font-medium text-foreground">Data</span> bölümünden verini dışa aktar. İnen ZIP dosyasını açmadan seç.
            </p>
          </div>
        </div>
        <p className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>
            Dosyan bu tarayıcıda açılır; kendisi sunucuya gitmez. Sunucuya yalnız başlıkların adı, yılı, yazarı, ISBN&apos;i ya da TMDB numarası, bitirdiğin
            günler, puanların, yeniden izleme işaretlerin ve incelemelerin gider. Filmler ve diziler TMDB&apos;de, kitaplar Google Books ve Open Library&apos;de
            aranır.
          </span>
        </p>
        <div>
          <Label htmlFor={fid("file")} className="sr-only">
            Dışa aktarma dosyası
          </Label>
          <input ref={inputRef} id={fid("file")} type="file" accept=".zip,.csv,.json" multiple className="sr-only" onChange={onFile} disabled={reading} />
          <Button onClick={() => inputRef.current?.click()} disabled={reading}>
            {reading ? <Loader2 className="animate-spin" aria-hidden /> : <FileUp aria-hidden />} {reading ? "Okunuyor…" : "Dosya seç"}
          </Button>
        </div>
      </div>
    );
  }

  const label = SOURCE_LABEL[file.source];
  const noun = NOUN[file.source];
  const trakt = file.source === "trakt";
  const summary = summarize(file);
  const counts = { matched: 0, uncertain: 0, missing: 0, skipped: 0 };
  for (const result of results.values()) counts[result.status] += 1;
  const shows = new Set((file.seasons ?? []).map((season) => season.show.tmdb ?? season.show.title)).size;
  const plan = trakt && (phase === "review" || phase === "preview") ? traktPlan(file) : null;
  const finishedSeasons = plan ? plan.titles.filter((title) => title.mediaType === "tv").length : 0;
  const lead = trakt ? `${summary.titles} film` : `${summary.titles} ${noun}`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">{`${label} dosyası`}</p>
        {phase !== "writing" ? (
          <Button variant="link" size="sm" onClick={reset}>
            Başka dosya seç
          </Button>
        ) : null}
      </div>

      {phase === "summary" ? (
        <>
          {trakt ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">Neleri getireyim?</legend>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox className="mt-0.5" checked={kinds.movies} onChange={(event) => setKinds({ ...kinds, movies: event.target.checked })} />
                <span>
                  Filmler
                  <span className="block text-xs text-muted-foreground">{`${lead}: ${summary.dated} izleme günüyle, ${summary.undated} film tarihsiz, ${summary.ratings} puan`}</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox className="mt-0.5" checked={kinds.series} onChange={(event) => setKinds({ ...kinds, series: event.target.checked })} />
                <span>
                  Diziler
                  <span className="block text-xs text-muted-foreground">
                    {`${shows} dizi, ${(file.seasons ?? []).length} sezon. Bütün bölümlerini izlediğin sezonlar günlüğe gider, son bölümü işaretlediğin günle; kaç bölüm olduğuna TMDB'de bakılır.`}
                  </span>
                </span>
              </label>
            </fieldset>
          ) : (
            <ul className="list-inside list-disc text-sm">
              <li>{`${summary.titles} ${noun} günlüğüne gidecek: ${summary.dated} kayıt günüyle, ${summary.undated} ${noun} tarihsiz`}</li>
              <li>{`${summary.ratings} puan, ${summary.notes} ${file.source === "letterboxd" ? "inceleme" : "yorum"}`}</li>
            </ul>
          )}
          {file.lists.length > 0 ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">Kişisel liste olarak getir (gizli açılır)</legend>
              {file.lists.map((list) => (
                <label key={list.key} className="flex items-start gap-2 text-sm">
                  <Checkbox
                    className="mt-0.5"
                    checked={lists.has(list.key)}
                    onChange={(event) => {
                      const next = new Set(lists);
                      if (event.target.checked) next.add(list.key);
                      else next.delete(list.key);
                      setLists(next);
                    }}
                  />
                  <span className="wrap-anywhere">
                    {list.title} <span className="text-muted-foreground">({list.items.length})</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}
          <label className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-0.5" checked={isPrivate} onChange={(event) => setPrivate(event.target.checked)} />
            <span>
              Günlüğe eklenenleri yalnız ben göreyim
              <span className="block text-xs text-muted-foreground">İşaretlemezsen, günlüğe elle eklediklerin gibi gruplarındaki kişiler de görür.</span>
            </span>
          </label>
          <p className="text-xs text-muted-foreground">
            Ortak listelere öge eklenmez; katıldığın ortak listelerde bekleyen bir şeyi izlediysen orada da “İzledim” sayılır. Aynı şey Claquette&apos;te de varsa ve bilgileri farklıysa, önizlemede hangisinin geçerli olacağını sorarım.
          </p>
          <div>
            <Button onClick={() => void match(file)} disabled={toMatch(file).length === 0}>{`Başlıkları bul (${toMatch(file).length})`}</Button>
          </div>
        </>
      ) : null}

      {phase === "matching" && !problem ? <Progress {...progress} /> : null}

      {phase === "review" ? (
        <>
          <p className="text-sm">
            {`${counts.matched} ${noun} bulundu`}
            {counts.uncertain > 0 ? `, ${counts.uncertain} için emin olamadım` : ""}
            {counts.missing > 0 ? `, ${counts.missing} bulunamadı` : ""}
            {counts.skipped > 0 ? `, ${counts.skipped} atlandı` : ""}.
          </p>
          <ImportReview file={file} results={results} onResult={(result) => setResults((current) => new Map(current).set(result.key, result))} />
          {plan && kinds.series ? (
            <section className="flex flex-col gap-2 text-sm" aria-label="Sezonlar">
              <h4 className="font-medium">Sezonlar</h4>
              <ul className="list-inside list-disc">
                <li>{`${finishedSeasons} sezonu bitirmişsin: günlüğe gidecek`}</li>
                {plan.partial.length > 0 ? <li>{`${plan.partial.length} sezon yarım kalmış (bütün bölümleri izlenmemiş): günlüğe gitmez`}</li> : null}
                {plan.unknown > 0 ? <li>{`${plan.unknown} sezon TMDB'de bulunamadı: atlanır`}</li> : null}
              </ul>
              {plan.partial.length > 0 ? (
                <label className="flex items-start gap-2">
                  <Checkbox className="mt-0.5" checked={partialList} onChange={(event) => setPartialList(event.target.checked)} />
                  <span>
                    {`Yarım kalan sezonları gizli bir listeye ekle (“${PARTIAL_LIST.title}”)`}
                    <span className="block text-xs text-muted-foreground">Kaldığın yeri unutmamak için. Sonra bitirirsen, yeni dosyayla günlüğüne gider.</span>
                  </span>
                </label>
              ) : null}
            </section>
          ) : null}
          {plan ? <CatchUpPicker items={plan.catchUp} useDay={useDay} onChange={setUseDay} /> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void runPreview(file)}>Önizle</Button>
            {counts.uncertain + counts.missing > 0 ? <p className="text-xs text-muted-foreground">Seçmediklerin bu sefer atlanır; dosyayı yeniden yüklersen yine sorulur.</p> : null}
          </div>
        </>
      ) : null}

      {phase === "preview" && !problem ? (
        preview ? (
          <>
            <ul className="list-inside list-disc text-sm">
              <li>{`${preview.added} yeni kayıt günlüğüne eklenecek`}</li>
              {preview.updated > 0 ? <li>{`${preview.updated} kaydın bilgisi ${SOURCE_AT[file.source]}yle değişecek`}</li> : null}
              {preview.skipped > 0 ? <li>{`${preview.skipped} ${noun} bulunamadığı için atlanacak`}</li> : null}
              {preview.dismissed > 0 ? <li>{`${preview.dismissed} kaydı Claquette'te sildiğin için yeniden eklenmeyecek`}</li> : null}
              {preview.leaving > 0 ? (
                <li>{`${preview.leaving} öge bitirdiklerini kendiliğinden çıkaran listelerinden çıkacak (${preview.leavingLists.map((title) => `“${title}”`).join(", ")})`}</li>
              ) : null}
              {preview.finishing > 0 ? (
                <li>{`${preview.finishing} öge ortak listelerinde bitirdin olarak işaretlenecek (${preview.finishingLists.map((title) => `“${title}”`).join(", ")})`}</li>
              ) : null}
              {listsToWrite(file).map((list) => (
                <li key={list.key} className="wrap-anywhere">{`“${list.title}” listesine ${list.items.filter((item) => matched(results, item.titleKey)).length} öge`}</li>
              ))}
            </ul>
            <ConflictChoice conflicts={preview.conflicts} at={SOURCE_AT[file.source]} policy={policy} flipped={flipped} onPolicy={setPolicy} onFlipped={setFlipped} />
            {preview.changes.length > 0 ? (
              <details className="rounded-lg border p-3 text-sm">
                <summary className="cursor-pointer font-medium">Değişecek kayıtlar</summary>
                <ul className="mt-2 flex flex-col gap-1">
                  {preview.changes.slice(0, 200).map((change, index) => (
                    <li key={index} className="wrap-anywhere">
                      <span className="font-medium">{change.title}</span>: <span className="text-muted-foreground">{change.lines.join(", ")}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void write(file)}>Aktar</Button>
              <Button variant="outline" onClick={() => setPhase("review")}>
                Geri
              </Button>
            </div>
          </>
        ) : (
          <p className="flex items-center gap-2 text-sm" role="status">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden /> Önizleme hazırlanıyor…
          </p>
        )
      ) : null}

      {phase === "writing" && !problem ? <Progress {...progress} /> : null}

      {phase === "done" && outcome ? (
        <div className="flex flex-col gap-3" role="status">
          <p className="text-sm font-medium">Aktarım bitti.</p>
          {outcome.kept ? null : <p className="text-sm text-muted-foreground">Yeni bir şey yoktu: günlüğün ve listelerin bu dosyayla zaten aynı.</p>}
          <ul className="list-inside list-disc text-sm">
            <li>{`${outcome.added} kayıt günlüğüne eklendi`}</li>
            {outcome.updated > 0 ? <li>{`${outcome.updated} kayıt güncellendi`}</li> : null}
            {outcome.listItems > 0 ? <li>{`${outcome.listItems} öge listelerine eklendi`}</li> : null}
            {outcome.removed > 0 ? <li>{`${outcome.removed} öge bitirdiklerini kendiliğinden çıkaran listelerinden çıktı`}</li> : null}
            {outcome.finished > 0 ? <li>{`${outcome.finished} öge ortak listelerinde bitirdin olarak işaretlendi`}</li> : null}
            {outcome.full > 0 ? <li>{`${outcome.full} öge liste dolu olduğu için eklenemedi`}</li> : null}
            {outcome.failed > 0 ? <li>{`${outcome.failed} başlık kaynağından alınamadı; dosyayı yeniden yüklersen yeniden denenir`}</li> : null}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Link href="/diary" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/85">
              Günlüğüne git
            </Link>
            <Link href="/lists" className="inline-flex h-10 items-center rounded-lg border bg-card px-4 text-sm font-medium hover:bg-muted">
              Listelerine git
            </Link>
            {outcome.kept ? (
              <Button variant="ghost" onClick={() => void undo(outcome.importId)}>
                Geri al
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {problem ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 p-3 text-sm" role="alert">
          <span>{problem}</span>
          <Button size="sm" variant="outline" onClick={retry}>
            Yeniden dene
          </Button>
        </div>
      ) : null}
    </div>
  );
}
