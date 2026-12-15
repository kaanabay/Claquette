// Reading an upload in the browser: a Letterboxd or Trakt ZIP (or some of its files), or a Goodreads CSV.
// Only the files an import needs are unzipped; the rest (profile.csv with the e-mail address, Trakt's
// user-profile.json…) stay compressed in memory and are dropped. Nothing here talks to the server.
import { unzipSync } from "fflate";
import type { ImportFile } from "./domain";
import { looksLikeGoodreads, readGoodreads } from "./goodreads";
import { isLetterboxdFile, looksLikeLetterboxd, readLetterboxd } from "./letterboxd";
import { isTraktFile, looksLikeTrakt, readTrakt } from "./trakt";

/** A file the page can't read; its message is for the person. */
export class UploadError extends Error {}

/** Exports past this size aren't what we expect (a large Letterboxd ZIP is a few MB). */
const MAX_BYTES = 60 * 1024 * 1024;

const decoder = new TextDecoder("utf-8");

/** What an upload holds; a Trakt export also names its catch-up minutes (see readTrakt). */
export type Upload = ImportFile & { catchUp?: string[] };

export async function readUpload(files: readonly File[]): Promise<Upload> {
  if (files.length === 0) throw new UploadError("Bir dosya seç.");
  if (files.some((file) => file.size > MAX_BYTES)) throw new UploadError("Dosya çok büyük. Letterboxd'un ya da Trakt'ın ZIP'ini, Goodreads'in CSV'sini seç.");
  const texts = new Map<string, string>();
  for (const file of files) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".zip")) {
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
          filter: (entry) => isLetterboxdFile(entry.name) || isTraktFile(entry.name) || /goodreads.*\.csv$/i.test(entry.name),
        });
      } catch {
        throw new UploadError("ZIP dosyası açılamadı. Siteden indirdiğin dosyayı olduğu gibi seç.");
      }
      for (const [path, bytes] of Object.entries(entries)) texts.set(path, decoder.decode(bytes));
    } else if (name.endsWith(".csv") || isTraktFile(name)) {
      texts.set(file.name, await file.text());
    }
  }
  if (texts.size === 0) throw new UploadError("Bu dosyada okunacak bir şey yok. Letterboxd'un ya da Trakt'ın ZIP'ini, Goodreads'in CSV'sini seç.");

  const goodreads = [...texts.values()].find(looksLikeGoodreads);
  if (goodreads) return readGoodreads(goodreads);
  if (looksLikeLetterboxd(texts)) return readLetterboxd(texts);
  if (looksLikeTrakt(texts)) return readTrakt(texts);
  throw new UploadError("Bu bir Letterboxd, Goodreads ya da Trakt dosyasına benzemiyor.");
}
