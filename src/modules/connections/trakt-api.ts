import "server-only";
import { apiAddress } from "@/modules/media/providers/types";
import { ConnectionError } from "./feed";
import type { TraktTokens } from "./trakt";

// Trakt's API (trakt.tv/oauth/applications: the app's id in TRAKT_CLIENT_ID; Trakt issues no secret, sign-in
// is PKCE). The person allows Claquette on Trakt's own page (OAuth, every OAuth route on auth.trakt.tv);
// Claquette keeps the tokens sealed and reads only their history and ratings (api.trakt.tv). Without the id
// the connection isn't offered.

const api = () => apiAddress("https://api.trakt.tv", "trakt");
const auth = () => apiAddress("https://auth.trakt.tv", "trakt-auth");
const clientId = () => process.env.TRAKT_CLIENT_ID ?? "";

export const traktConfigured = () => Boolean(process.env.TRAKT_CLIENT_ID);

/** The app's own address, as sign-in has it (the redirect address registered on Trakt is built from it). */
function publicOrigin(): string {
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return (process.env.BETTER_AUTH_URL || (production ? `https://${production}` : "http://localhost:3000")).replace(/\/$/, "");
}

export const traktRedirectUri = () => `${publicOrigin()}/api/connections/trakt/callback`;

/**
 * Between "Trakt'a bağlan" and Trakt sending the person back: the one-time `state`, the PKCE verifier, what
 * they chose, who they are.
 */
export const TRAKT_STATE_COOKIE = "claquette-trakt-state";
export const TRAKT_STATE_PATH = "/api/connections/trakt";

/** Trakt's page where the person allows Claquette, carrying `state` back; `challenge` is the verifier's hash. */
export function traktAuthorizeUrl(state: string, challenge: string): string {
  const url = new URL(`${auth()}/oauth/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId());
  url.searchParams.set("redirect_uri", traktRedirectUri());
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

const UNREACHABLE = "Trakt'a şu an ulaşılamıyor; birazdan yeniden denenecek.";
export const EXPIRED = "Trakt izni bitmiş; bağlantıyı kaldırıp yeniden bağla.";

const headers = (token?: string): Record<string, string> => ({
  "content-type": "application/json",
  "trakt-api-version": "2",
  "trakt-api-key": clientId(),
  "user-agent": "Claquette/1.0",
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

async function call(url: string, init: { method?: "GET" | "POST"; token?: string; body?: unknown }): Promise<Response> {
  try {
    return await fetch(url, {
      method: init.method ?? "GET",
      headers: headers(init.token),
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ConnectionError(UNREACHABLE);
  }
}

type TokenAnswer = { access_token?: string; refresh_token?: string; expires_in?: number; created_at?: number };

function tokensOf(answer: TokenAnswer): TraktTokens {
  if (!answer.access_token || !answer.refresh_token) throw new ConnectionError("Trakt'ın cevabı okunamadı.");
  const created = typeof answer.created_at === "number" ? answer.created_at * 1000 : Date.now();
  return { access: answer.access_token, refresh: answer.refresh_token, expiresAt: created + (answer.expires_in ?? 86_400) * 1000 };
}

async function token(body: Record<string, string>): Promise<TraktTokens> {
  const response = await call(`${auth()}/oauth/token`, {
    method: "POST",
    body: { ...body, client_id: clientId(), redirect_uri: traktRedirectUri() },
  });
  if (response.status === 400 || response.status === 401) throw new ConnectionError(EXPIRED);
  if (!response.ok) throw new ConnectionError(UNREACHABLE);
  return tokensOf((await response.json()) as TokenAnswer);
}

/** The code Trakt's page sent back, with the verifier its challenge was made from, for tokens. */
export const exchangeTraktCode = (code: string, verifier: string) =>
  token({ code, code_verifier: verifier, grant_type: "authorization_code" });

/** New tokens for ones about to run out (a refresh token works once: both are replaced). */
export const refreshTraktTokens = (tokens: TraktTokens) => token({ refresh_token: tokens.refresh, grant_type: "refresh_token" });

/** Takes the permission back on Trakt (best effort: the connection goes either way). */
export async function revokeTrakt(tokens: TraktTokens): Promise<void> {
  try {
    await call(`${auth()}/oauth/revoke`, { method: "POST", body: { token: tokens.access, client_id: clientId() } });
  } catch {
    // Trakt unreachable: the tokens are deleted here anyway.
  }
}

/** A GET of the person's own data. */
export async function traktGet<T>(path: string, tokens: TraktTokens): Promise<T> {
  const response = await call(`${api()}${path}`, { token: tokens.access });
  if (response.status === 401 || response.status === 403) throw new ConnectionError(EXPIRED);
  if (!response.ok) throw new ConnectionError(UNREACHABLE);
  return (await response.json()) as T;
}

/** Every page of a list (at most `maxPages` of 100). */
export async function traktPages<T>(path: string, tokens: TraktTokens, maxPages = 20): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const response = await call(`${api()}${path}${path.includes("?") ? "&" : "?"}page=${page}&limit=100`, { token: tokens.access });
    if (response.status === 401 || response.status === 403) throw new ConnectionError(EXPIRED);
    if (!response.ok) throw new ConnectionError(UNREACHABLE);
    items.push(...((await response.json()) as T[]));
    const pages = Number(response.headers.get("x-pagination-page-count") ?? 1);
    if (!Number.isFinite(pages) || page >= pages) break;
  }
  return items;
}

/** The person's name on Trakt. */
export async function traktUsername(tokens: TraktTokens): Promise<string> {
  const settings = await traktGet<{ user?: { username?: string; ids?: { slug?: string } } }>("/users/settings", tokens);
  return settings.user?.username || settings.user?.ids?.slug || "Trakt";
}
