// Albums and songs: where to listen to them, and how long a song is. Pure; server and browser.
import { leadTitle, type Titled } from "./titles";

const MUSIC_TYPES: readonly string[] = ["album", "song"];

export const isMusic = (mediaType: string) => MUSIC_TYPES.includes(mediaType);

export type Listenable = Titled & { mediaType: string; creators: readonly string[]; externalUrl: string | null };

/** A place to play an item; `hint` says what the link does ("Spotify’da ara"). */
export type ListenLink = { service: string; href: string; hint: string };

/** "Bien fait pour toi - EP" → "Bien fait pour toi": Apple's suffix means nothing to other services. */
export const releaseName = (title: string) => title.replace(/\s+-\s+(Single|EP)$/i, "").trim();

function isAppleMusicUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    return new URL(url).hostname === "music.apple.com";
  } catch {
    return false;
  }
}

/**
 * Where an album or a song can be played: its own page on Apple Music when it came from there (else a
 * search there), and a search on Spotify and YouTube Music for the artist and the name. Their APIs are
 * closed to an app like this one, a search link needs none and sends nothing until it is clicked.
 * Nothing for other types.
 */
export function listenLinks(media: Listenable): ListenLink[] {
  if (!isMusic(media.mediaType)) return [];
  const query = encodeURIComponent([media.creators[0], releaseName(leadTitle(media))].filter(Boolean).join(" "));
  return [
    isAppleMusicUrl(media.externalUrl)
      ? { service: "Apple Music", href: media.externalUrl, hint: "Apple Music’te aç" }
      : { service: "Apple Music", href: `https://music.apple.com/tr/search?term=${query}`, hint: "Apple Music’te ara" },
    { service: "Spotify", href: `https://open.spotify.com/search/${query}`, hint: "Spotify’da ara" },
    { service: "YouTube Music", href: `https://music.youtube.com/search?q=${query}`, hint: "YouTube Music’te ara" },
  ];
}

/** 239 → "3:59". */
export function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
}
