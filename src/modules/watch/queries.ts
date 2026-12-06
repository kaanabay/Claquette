import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { mediaItems, users } from "@/db/schema";
import { tmdbWatchProviders } from "@/modules/media/providers/tmdb";
import {
  countryName,
  countrySourceNote,
  isWatchable,
  isWatchCountry,
  readWatchProviders,
  resolveCountry,
  type CountryChoice,
  type WatchProviders,
} from "./domain";

/** The request header Vercel fills with the country the connection comes from ("TR"); absent elsewhere. */
export const COUNTRY_HEADER = "x-vercel-ip-country";

/** The viewer's country for "Nerede izlenir" (see `resolveCountry`); `guessed` is the header's value. */
export async function viewerCountry(userId: string, guessed: string | null): Promise<CountryChoice> {
  const [row] = await db.select({ country: users.country }).from(users).where(eq(users.id, userId)).limit(1);
  return resolveCountry(row?.country ?? null, guessed);
}

/** The account page's "Ülke": what is saved, and what "Otomatik" gives now ("Almanya (bağlantına göre)"). */
export async function getCountrySetting(userId: string, guessed: string | null): Promise<{ saved: string | null; automatic: string }> {
  const [row] = await db.select({ country: users.country }).from(users).where(eq(users.id, userId)).limit(1);
  const stored = row?.country ?? null;
  const saved = isWatchCountry(stored) ? stored : null;
  const automatic = resolveCountry(null, guessed);
  return { saved, automatic: `${countryName(automatic.code)} (${countrySourceNote(automatic.source)})` };
}

export type WatchInfo = {
  country: CountryChoice & { name: string };
  /** "ok": offers found; "none": TMDB knows nothing there; "unavailable": TMDB didn't answer. */
  status: "ok" | "none" | "unavailable";
  providers: WatchProviders | null;
};

/** Where an item is watched in a country; never throws (a slow or failing TMDB only hides the offers). */
export async function loadWatchProviders(externalId: string, country: CountryChoice): Promise<WatchInfo> {
  const named = { ...country, name: countryName(country.code) };
  try {
    const body = await tmdbWatchProviders(externalId);
    if (body === null) return { country: named, status: "unavailable", providers: null };
    const providers = readWatchProviders(body, country.code);
    return { country: named, status: providers ? "ok" : "none", providers };
  } catch {
    return { country: named, status: "unavailable", providers: null };
  }
}

/** "Nerede izlenir" for a catalog item as the viewer asks it; null when the item has no such data. */
export async function getWatchInfo(userId: string, mediaItemId: string, guessed: string | null): Promise<WatchInfo | null> {
  const [media] = await db
    .select({ source: mediaItems.source, mediaType: mediaItems.mediaType, externalId: mediaItems.externalId })
    .from(mediaItems)
    .where(eq(mediaItems.id, mediaItemId))
    .limit(1);
  if (!media || !isWatchable(media) || !media.externalId) return null;
  return loadWatchProviders(media.externalId, await viewerCountry(userId, guessed));
}
