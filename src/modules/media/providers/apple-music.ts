import { fetchJson, TTL, yearOf, type MediaDetails, type MediaProvider, type MediaSearchResult } from "./types";

// Apple Music's catalog through the keyless iTunes Search API, the same service the podcasts use
// (about 20 requests a minute between them). Albums include EPs and singles, which Apple names
// "… - EP" and "… - Single"; the names are kept as they are. Ids carry the kind:
// "album:<collectionId>", "song:<trackId>".
const BASE = "https://itunes.apple.com";
const COUNTRY = "TR";
const LIMIT = 12;
const PROVIDER = { provider: "apple_music", providerLabel: "Apple Music" } as const;

export type AppleCollection = {
  wrapperType: "collection";
  collectionId: number;
  collectionName: string;
  artistName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  collectionViewUrl?: string;
  collectionExplicitness?: string;
  trackCount?: number;
  primaryGenreName?: string;
};

export type AppleTrack = {
  wrapperType: "track";
  kind?: string;
  trackId: number;
  trackName: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  trackViewUrl?: string;
  trackExplicitness?: string;
  trackTimeMillis?: number;
  primaryGenreName?: string;
};

type AppleResult = AppleCollection | AppleTrack | { wrapperType: "artist" };

const isCollection = (result: AppleResult): result is AppleCollection => result.wrapperType === "collection";
const isSong = (result: AppleResult): result is AppleTrack => result.wrapperType === "track" && result.kind === "song";

/** "album:1078283663" → { kind: "album", id: "1078283663" }; anything else is not ours. */
export function parseAppleMusicId(externalId: string): { kind: "album" | "song"; id: string } | null {
  const match = externalId.match(/^(album|song):(\d+)$/);
  return match ? { kind: match[1] as "album" | "song", id: match[2] } : null;
}

/** Apple's artwork at another size: ".../100x100bb.jpg" → ".../600x600bb.jpg". */
export function artworkAt(url: string | undefined, size: number): string | null {
  if (!url) return null;
  return url.replace(/\/\d+x\d+bb\.(jpg|png|webp)$/, `/${size}x${size}bb.$1`);
}

/** Apple's links without the referral parameter (`uo=4`); a song's `i=` stays. */
export function cleanAppleUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete("uo");
    return parsed.toString();
  } catch {
    return null;
  }
}

/** The censored copy of an album or song is left out when the original is among the results too. */
export function withoutCleanTwins<T>(items: readonly T[], key: (item: T) => string, isClean: (item: T) => boolean): T[] {
  const originals = new Set(items.filter((item) => !isClean(item)).map(key));
  return items.filter((item) => !isClean(item) || !originals.has(key(item)));
}

const fold = (text: string | undefined) => (text ?? "").toLocaleLowerCase("tr-TR").trim();
const genresOf = (genre: string | undefined) => (genre && genre !== "Music" ? [genre] : undefined);

export function albumResult(album: AppleCollection): MediaSearchResult {
  return {
    ...PROVIDER,
    externalId: `album:${album.collectionId}`,
    mediaType: "album",
    title: album.collectionName,
    originalTitle: null,
    year: yearOf(album.releaseDate),
    creators: album.artistName ? [album.artistName] : [],
    imageUrl: album.artworkUrl100 ?? null,
    detail: album.trackCount ? `${album.trackCount} şarkı` : null,
  };
}

export function songResult(song: AppleTrack): MediaSearchResult {
  return {
    ...PROVIDER,
    externalId: `song:${song.trackId}`,
    mediaType: "song",
    title: song.trackName,
    originalTitle: null,
    year: yearOf(song.releaseDate),
    creators: song.artistName ? [song.artistName] : [],
    imageUrl: song.artworkUrl100 ?? null,
    detail: song.collectionName ?? null,
  };
}

/** A search's rows: albums (EPs and singles among them) or songs, without censored twins. */
export function searchResults(results: readonly AppleResult[], mediaType: string): MediaSearchResult[] {
  if (mediaType === "album") {
    const albums = results.filter(isCollection);
    return withoutCleanTwins(
      albums,
      (album) => `${fold(album.collectionName)}|${fold(album.artistName)}`,
      (album) => album.collectionExplicitness === "cleaned",
    ).map(albumResult);
  }
  if (mediaType === "song") {
    const songs = results.filter(isSong);
    return withoutCleanTwins(
      songs,
      (song) => `${fold(song.trackName)}|${fold(song.artistName)}|${fold(song.collectionName)}`,
      (song) => song.trackExplicitness === "cleaned",
    ).map(songResult);
  }
  return [];
}

/** An album as the catalog keeps it; its tracks give the running time. */
export function albumDetails(album: AppleCollection, tracks: readonly AppleTrack[]): MediaDetails {
  const millis = tracks.reduce((sum, track) => sum + (track.trackTimeMillis ?? 0), 0);
  return {
    mediaType: "album",
    title: album.collectionName,
    originalTitle: null,
    year: yearOf(album.releaseDate),
    creators: album.artistName ? [album.artistName] : [],
    description: null,
    imageUrl: artworkAt(album.artworkUrl100, 600),
    externalId: `album:${album.collectionId}`,
    externalUrl: cleanAppleUrl(album.collectionViewUrl),
    metadata: {
      tracks: album.trackCount,
      runtimeMinutes: millis > 0 ? Math.max(1, Math.round(millis / 60000)) : undefined,
      genres: genresOf(album.primaryGenreName),
    },
  };
}

export function songDetails(song: AppleTrack): MediaDetails {
  return {
    mediaType: "song",
    title: song.trackName,
    originalTitle: null,
    year: yearOf(song.releaseDate),
    creators: song.artistName ? [song.artistName] : [],
    description: null,
    imageUrl: artworkAt(song.artworkUrl100, 600),
    externalId: `song:${song.trackId}`,
    externalUrl: cleanAppleUrl(song.trackViewUrl),
    metadata: {
      album: song.collectionName,
      durationSeconds: song.trackTimeMillis ? Math.round(song.trackTimeMillis / 1000) : undefined,
      genres: genresOf(song.primaryGenreName),
    },
  };
}

export const appleMusicProvider: MediaProvider = {
  id: "apple_music",
  label: "Apple Music",
  mediaTypes: ["album", "song"],

  isConfigured: () => true,

  async search(query, mediaType) {
    if (mediaType !== "album" && mediaType !== "song") return [];
    const url = `${BASE}/search?media=music&entity=${mediaType}&limit=${LIMIT}&country=${COUNTRY}&term=${encodeURIComponent(query)}`;
    const data = await fetchJson<{ results?: AppleResult[] }>(url, { next: { revalidate: TTL.search } });
    return searchResults(data.results ?? [], mediaType);
  },

  async getDetails(externalId, mediaType) {
    const parsed = parseAppleMusicId(externalId);
    if (!parsed || parsed.kind !== mediaType) return null;
    // An album comes with its songs (for the running time); a song alone.
    const url =
      parsed.kind === "album"
        ? `${BASE}/lookup?id=${parsed.id}&entity=song&limit=200&country=${COUNTRY}`
        : `${BASE}/lookup?id=${parsed.id}&country=${COUNTRY}`;
    const data = await fetchJson<{ results?: AppleResult[] }>(url, { next: { revalidate: TTL.details } });
    const results = data.results ?? [];
    if (parsed.kind === "album") {
      const album = results.find(isCollection);
      return album ? albumDetails(album, results.filter(isSong)) : null;
    }
    const song = results.find(isSong);
    return song ? songDetails(song) : null;
  },
};
