// "Nerede izlenir": where a film or a series streams, rents or sells in one country. The data is
// JustWatch's, served by TMDB. Pure rules: which countries, which one the viewer gets, how TMDB's answer reads.

/** Countries JustWatch covers, as TMDB lists them (`/watch/providers/regions`, 2026-12). */
export const WATCH_COUNTRIES: readonly string[] = [
  "AD", "AE", "AG", "AL", "AO", "AR", "AT", "AU", "AZ", "BA", "BB", "BE", "BF", "BG", "BH", "BM", "BO", "BR", "BS", "BY",
  "BZ", "CA", "CD", "CH", "CI", "CL", "CM", "CO", "CR", "CU", "CV", "CY", "CZ", "DE", "DK", "DO", "DZ", "EC", "EE", "EG",
  "ES", "FI", "FJ", "FR", "GB", "GF", "GH", "GI", "GP", "GQ", "GR", "GT", "GY", "HK", "HN", "HR", "HU", "ID", "IE", "IL",
  "IN", "IQ", "IS", "IT", "JM", "JO", "JP", "KE", "KR", "KW", "LB", "LC", "LI", "LT", "LU", "LV", "LY", "MA", "MC", "MD",
  "ME", "MG", "MK", "ML", "MT", "MU", "MW", "MX", "MY", "MZ", "NE", "NG", "NI", "NL", "NO", "NZ", "OM", "PA", "PE", "PF",
  "PG", "PH", "PK", "PL", "PS", "PT", "PY", "QA", "RO", "RS", "RU", "SA", "SC", "SE", "SG", "SI", "SK", "SM", "SN", "SV",
  "TC", "TD", "TH", "TN", "TR", "TT", "TW", "TZ", "UA", "UG", "US", "UY", "VA", "VE", "XK", "YE", "ZA", "ZM", "ZW",
];

export const DEFAULT_COUNTRY = "TR";

export const isWatchCountry = (value: string | null | undefined): value is string => !!value && WATCH_COUNTRIES.includes(value);

/**
 * The viewer's country and where it came from: the one saved on their account; else the one their
 * connection comes from (Vercel's `x-vercel-ip-country`, read per request, never stored) if JustWatch
 * covers it; else Türkiye.
 */
export type CountryChoice = { code: string; source: "saved" | "guessed" | "default" };

export function resolveCountry(saved: string | null, guessed: string | null): CountryChoice {
  if (isWatchCountry(saved)) return { code: saved, source: "saved" };
  const guess = guessed?.trim().toUpperCase() ?? null;
  if (isWatchCountry(guess)) return { code: guess, source: "guessed" };
  return { code: DEFAULT_COUNTRY, source: "default" };
}

const NAMES = new Intl.DisplayNames(["tr"], { type: "region" });

/** "DE" → "Almanya". */
export const countryName = (code: string): string => NAMES.of(code) ?? code;

/** Every covered country by its Turkish name, for a picker. */
export function countryOptions(): { code: string; name: string }[] {
  return WATCH_COUNTRIES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

/** Films and series from TMDB have this data (seasons too); nothing else does. */
export const isWatchable = (media: { source: string; mediaType: string; externalId: string | null }): boolean =>
  media.source === "tmdb" && (media.mediaType === "movie" || media.mediaType === "tv") && !!media.externalId;

export type WatchOffer = { id: number; name: string; logoUrl: string | null };
export type WatchGroup = { kind: WatchKind; label: string; offers: WatchOffer[] };
/** `link`: TMDB's page listing every offer (it leads on to JustWatch). */
export type WatchProviders = { link: string | null; groups: WatchGroup[] };

type WatchKind = "flatrate" | "free" | "ads" | "rent" | "buy";
const KINDS: readonly (readonly [WatchKind, string])[] = [
  ["flatrate", "Abonelikle"],
  ["free", "Ücretsiz"],
  ["ads", "Reklamlı, ücretsiz"],
  ["rent", "Kirala"],
  ["buy", "Satın al"],
];

type RawOffer = { provider_id?: unknown; provider_name?: unknown; logo_path?: unknown; display_priority?: unknown };

const LOGO = "https://image.tmdb.org/t/p/w92";

/**
 * One country out of TMDB's `/watch/providers` answer (`{ results: { TR: { link, flatrate, rent, … } } }`):
 * the offers by kind, in JustWatch's order. Null when there is nothing for that country.
 */
export function readWatchProviders(body: unknown, country: string): WatchProviders | null {
  const results = (body as { results?: Record<string, unknown> } | null)?.results;
  const entry = results?.[country] as Record<string, unknown> | undefined;
  if (!entry || typeof entry !== "object") return null;
  const groups: WatchGroup[] = [];
  for (const [kind, label] of KINDS) {
    const raw = entry[kind];
    if (!Array.isArray(raw)) continue;
    const seen = new Set<number>();
    const offers = (raw as RawOffer[])
      .filter((offer) => typeof offer.provider_id === "number" && typeof offer.provider_name === "string" && offer.provider_name.trim())
      .sort((a, b) => Number(a.display_priority ?? 999) - Number(b.display_priority ?? 999))
      .flatMap((offer) => {
        const id = offer.provider_id as number;
        if (seen.has(id)) return [];
        seen.add(id);
        return [{ id, name: (offer.provider_name as string).trim(), logoUrl: typeof offer.logo_path === "string" ? `${LOGO}${offer.logo_path}` : null }];
      });
    if (offers.length > 0) groups.push({ kind, label, offers });
  }
  if (groups.length === 0) return null;
  const link = typeof entry.link === "string" && entry.link.startsWith("https://") ? entry.link : null;
  return { link, groups };
}

/** "Almanya için izlenebileceği bir yer bilinmiyor." ("için" spares the name a case suffix.) */
export function noOffersNote(code: string): string {
  return `${countryName(code)} için izlenebileceği bir yer bilinmiyor.`;
}

/** What the country line says after the name. */
export function countrySourceNote(source: CountryChoice["source"]): string | null {
  if (source === "guessed") return "bağlantına göre";
  if (source === "default") return "varsayılan";
  return null;
}
