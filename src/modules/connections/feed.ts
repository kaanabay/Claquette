import "server-only";
import { apiAddress } from "@/modules/media/providers/types";

/** Why a site couldn't be read: the sentence the connections page shows. */
export class ConnectionError extends Error {}

const UNREACHABLE = "Letterboxd'a şu an ulaşılamıyor; birazdan yeniden denenecek.";

/**
 * A member's public RSS feed. Only the username goes to Letterboxd (from this server); nothing is cached,
 * so a sync sees what was logged a minute ago.
 */
export async function fetchLetterboxdFeed(username: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${apiAddress("https://letterboxd.com", "letterboxd")}/${encodeURIComponent(username)}/rss/`, {
      cache: "no-store",
      headers: { accept: "application/rss+xml, application/xml;q=0.9" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ConnectionError(UNREACHABLE);
  }
  if (response.status === 404) throw new ConnectionError("Bu kullanıcı adıyla bir Letterboxd üyesi bulunamadı.");
  if (!response.ok) throw new ConnectionError(UNREACHABLE);
  const text = await response.text();
  if (!text.includes("<rss")) throw new ConnectionError("Letterboxd'ın cevabı okunamadı; birazdan yeniden denenecek.");
  return text;
}
