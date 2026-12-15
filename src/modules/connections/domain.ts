// Connections ("Bağlantılar"), as pure rules: a person's Letterboxd or Trakt keeps bringing what they log
// there into their diary, from the moment they connect it on. Each sync reads what the site has since then
// and writes it like an import (src/modules/imports): the same keys, the same merge, the same "Geri al".
import type { ImportSeen } from "@/db/schema";
import { seenOf, type ImportTitle } from "@/modules/imports/domain";

export type Provider = "letterboxd" | "trakt";

export const PROVIDER_LABEL: Record<Provider, string> = { letterboxd: "Letterboxd", trakt: "Trakt" };

/** "Letterboxd'dan", "Trakt'tan": the site's name with "-dan", as Turkish says it. */
export const PROVIDER_FROM: Record<Provider, string> = { letterboxd: "Letterboxd'dan", trakt: "Trakt'tan" };

/** "Letterboxd'da", "Trakt'ta". */
export const PROVIDER_AT: Record<Provider, string> = { letterboxd: "Letterboxd'da", trakt: "Trakt'ta" };

/** A connection is asked on its own (opening the app, the daily run) at most this often. */
export const SYNC_EVERY_MS = 15 * 60 * 1000;

/** Titles of two reads as one: titles by key, each watch once (the later read's copy wins). */
export function mergeTitles(...reads: readonly (readonly ImportTitle[])[]): ImportTitle[] {
  const titles = new Map<string, ImportTitle>();
  for (const read of reads) {
    for (const title of read) {
      const known = titles.get(title.key);
      if (!known) {
        titles.set(title.key, { ...title, watches: [...title.watches] });
        continue;
      }
      const watches = new Map(known.watches.map((watch) => [watch.key, watch]));
      for (const watch of title.watches) watches.set(watch.key, watch);
      titles.set(title.key, { ...known, ...title, tmdb: title.tmdb ?? known.tmdb, watches: [...watches.values()] });
    }
  }
  return [...titles.values()];
}

const sameSeen = (a: ImportSeen | null, b: ImportSeen) => a !== null && a.day === b.day && a.rating === b.rating && a.rewatch === b.rewatch && a.note === b.note;

/**
 * Only what is new or changed at the site since it was last brought: a watch whose link says the site said
 * the same last time is left out (written already, or deleted here since), and so is a title left without any.
 */
export function changedOnly(titles: readonly ImportTitle[], links: ReadonlyMap<string, ImportSeen | null>): ImportTitle[] {
  return titles.flatMap((title) => {
    const watches = title.watches.filter((watch) => !links.has(watch.key) || !sameSeen(links.get(watch.key) ?? null, seenOf(watch)));
    return watches.length > 0 ? [{ ...title, watches }] : [];
  });
}

/** The key the export file gives a film marked watched (with no day): `letterboxd:watched:<title key>`. */
export const watchedKey = (titleKey: string) => `letterboxd:watched:${titleKey}`;

/**
 * Letterboxd: a film an export brought as "watched" without a day joins its title again (as the site said it
 * then), so a first diary entry takes that row and gives it a day (planTitle), as the next export would.
 */
export function withWatchedRows(titles: readonly ImportTitle[], links: ReadonlyMap<string, ImportSeen | null>): ImportTitle[] {
  return titles.map((title) => {
    const key = watchedKey(title.key);
    if (!links.has(key) || title.watches.some((watch) => watch.key === key)) return title;
    const seen = links.get(key) ?? null;
    return { ...title, watches: [...title.watches, { key, day: null, rating: seen?.rating ?? null, rewatch: false, note: null }] };
  });
}

/** What a sync writes now, and the titles it holds back: those with a watch Claquette has other values for. */
export function holdBack(titles: readonly ImportTitle[], conflicts: ReadonlySet<string>): { now: ImportTitle[]; held: ImportTitle[] } {
  const held = titles.filter((title) => title.watches.some((watch) => conflicts.has(watch.key)));
  return { now: titles.filter((title) => !held.includes(title)), held };
}

export type SyncCounts = { added: number; updated: number; finished: number; pending: number };

/**
 * What a sync did, in a sentence ("Letterboxd'dan 2 kayıt günlüğüne geldi."), or null when nothing happened.
 * `waiting` says the titles held back are asked on the connections page.
 */
export function syncNotice(provider: Provider, counts: SyncCounts): string | null {
  const parts = [
    counts.added > 0 ? `${PROVIDER_FROM[provider]} ${counts.added} kayıt günlüğüne geldi.` : null,
    counts.updated > 0 ? `${counts.added > 0 ? "" : `${PROVIDER_FROM[provider]} `}${counts.updated} kayıt güncellendi.` : null,
    counts.finished > 0 ? `${counts.finished} öge ortak listelerinde de işaretlendi.` : null,
    counts.pending > 0 ? `${counts.pending} kayıt Claquette'tekinden farklı; Bağlantılar'da seni bekliyor.` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : null;
}
