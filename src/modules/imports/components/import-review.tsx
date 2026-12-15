"use client";

import { Search } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/fields";
import { toast } from "@/components/ui/toaster";
import type { ImportCandidate } from "@/db/schema";
import { MediaCover } from "@/modules/media/components/media-cover";
import type { MediaSearchResult } from "@/modules/media/providers/types";
import { decideImportMatchAction } from "../actions";
import type { ImportFile, ImportTitle } from "../domain";
import type { MatchResult } from "../match";

/** How many of each kind show before "Daha fazla göster". */
const FIRST = 10;

const PROVIDERS = { movie: ["tmdb"], book: ["google_books", "open_library"], tv: ["tmdb"] } as const;

const describe = (candidate: ImportCandidate) =>
  [candidate.year, candidate.creators.slice(0, 2).join(", "), candidate.originalTitle].filter(Boolean).join(" · ");

/**
 * The titles the import wasn't sure of (pick one of its candidates, or none) and those it didn't find
 * (search by hand, or skip). Each answer is kept, so the same file won't ask again.
 */
export function ImportReview({ file, results, onResult }: { file: ImportFile; results: ReadonlyMap<string, MatchResult>; onResult: (result: MatchResult) => void }) {
  const open = file.titles.filter((title) => {
    const status = results.get(title.key)?.status;
    return status === "uncertain" || status === "missing";
  });
  const [shown, setShown] = useState(FIRST);
  if (open.length === 0) return null;
  return (
    <section className="flex flex-col gap-3" aria-label="Karar bekleyen başlıklar">
      <h4 className="text-sm font-medium">Karar bekleyenler</h4>
      <ul className="flex flex-col gap-3">
        {open.slice(0, shown).map((title) => (
          <ReviewItem key={title.key} source={file.source} title={title} result={results.get(title.key)!} onResult={onResult} />
        ))}
      </ul>
      {open.length > shown ? (
        <div>
          <Button variant="outline" size="sm" onClick={() => setShown(shown + FIRST * 2)}>
            {`Daha fazla göster (${open.length - shown})`}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function ReviewItem({ source, title, result, onResult }: { source: ImportFile["source"]; title: ImportTitle; result: MatchResult; onResult: (result: MatchResult) => void }) {
  const [pending, startTransition] = useTransition();
  const [found, setFound] = useState<ImportCandidate[] | null>(null);
  const [query, setQuery] = useState(title.title);
  const icon = title.mediaType === "movie" ? "🎬" : title.mediaType === "tv" ? "📺" : "📚";

  const decide = (choice: ImportCandidate | null) =>
    startTransition(async () => {
      const response = await decideImportMatchAction({ source, key: title.key, choice });
      if ("error" in response) toast(response.error, { isError: true });
      else onResult(response.result);
    });

  async function search(event: FormEvent) {
    event.preventDefault();
    if (query.trim().length < 2) return;
    const response = await fetch(`/api/media/search?type=${title.mediaType}&q=${encodeURIComponent(query.trim())}`);
    if (!response.ok) {
      toast("Arama yapılamadı.", { isError: true });
      return;
    }
    const data = (await response.json()) as { results: MediaSearchResult[] };
    const allowed: readonly string[] = PROVIDERS[title.mediaType];
    setFound(
      data.results
        .filter((item) => allowed.includes(item.provider) && item.mediaType === title.mediaType)
        .slice(0, 6)
        .map((item) => ({
          provider: item.provider,
          externalId: item.externalId,
          mediaType: item.mediaType,
          title: item.title,
          originalTitle: item.originalTitle,
          year: item.year,
          creators: item.creators,
          imageUrl: item.imageUrl,
        })),
    );
  }

  const candidates = found ?? result.candidates;
  return (
    <li className="rounded-lg border p-3">
      <p className="text-sm font-medium wrap-anywhere">
        {title.title}
        {title.year ? <span className="font-normal text-muted-foreground">{` (${title.year})`}</span> : null}
        {title.creators.length > 0 ? <span className="font-normal text-muted-foreground">{` · ${title.creators.slice(0, 2).join(", ")}`}</span> : null}
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">{result.status === "uncertain" && !found ? "Hangisi?" : found ? "Arama sonuçları" : "Bulunamadı. Başka bir adla ara ya da atla."}</p>
      {candidates.length > 0 ? (
        <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {candidates.map((candidate) => (
            <li key={`${candidate.provider}:${candidate.externalId}`}>
              <button
                type="button"
                disabled={pending}
                onClick={() => decide(candidate)}
                className="flex w-full items-start gap-2 rounded-md border p-2 text-left text-sm hover:bg-muted disabled:opacity-50"
              >
                <MediaCover src={candidate.imageUrl} title={candidate.title} icon={icon} className="w-9" />
                <span className="min-w-0">
                  <span className="block font-medium wrap-anywhere">{candidate.title}</span>
                  <span className="block text-xs text-muted-foreground wrap-anywhere">{describe(candidate)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : found ? (
        <p className="mt-2 text-xs text-muted-foreground">Sonuç yok.</p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <form onSubmit={search} className="flex min-w-0 flex-1 items-center gap-2">
          <Input value={query} onChange={(event) => setQuery(event.target.value)} aria-label={`${title.title}: ara`} className="h-8 min-w-0 flex-1" />
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            <Search aria-hidden /> Ara
          </Button>
        </form>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => decide(null)}>
          {result.status === "uncertain" ? "Hiçbiri" : "Atla"}
        </Button>
      </div>
    </li>
  );
}
