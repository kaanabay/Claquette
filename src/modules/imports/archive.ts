// Reading an upload in the browser: a Letterboxd ZIP (or some of its CSV files), or a Goodreads CSV.
// Only the files an import needs are unzipped; the rest (profile.csv with the e-mail address…) stay
// compressed in memory and are dropped. Nothing here talks to the server.
import { unzipSync } from "fflate";
import type { ImportFile } from "./domain";
import { looksLikeGoodreads, readGoodreads } from "./goodreads";
import { isLetterboxdFile, looksLikeLetterboxd, readLetterboxd } from "./letterboxd";

/** A file the page can't read; its message is for the person. */
export class UploadError extends Error {}

/** Exports past this size aren't what we expect (a large Letterboxd ZIP is a few MB). */
const MAX_BYTES = 60 * 1024 * 1024;

const decoder = new TextDecoder("utf-8");

export async function readUpload(files: readonly File[]): Promise<ImportFile> {
  if (files.length === 0) throw new UploadError("Bir dosya seç.");
  if (files.some((file) => file.size > MAX_BYTES)) throw new UploadError("Dosya çok büyük. Letterboxd'un ZIP'ini ya da Goodreads'in CSV'sini seç.");
  const texts = new Map<string, string>();
  for (const file of files) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".zip")) {
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (entry) => isLetterboxdFile(entry.name) || /goodreads.*\.csv$/i.test(entry.name) });
      } catch {
        throw new UploadError("ZIP dosyası açılamadı. Letterboxd'dan indirdiğin dosyayı olduğu gibi seç.");
      }
      for (const [path, bytes] of Object.entries(entries)) texts.set(path, decoder.decode(bytes));
    } else if (name.endsWith(".csv")) {
      texts.set(file.name, await file.text());
    }
  }
  if (texts.size === 0) throw new UploadError("Bu dosyada okunacak bir şey yok. Letterboxd'un ZIP'ini ya da Goodreads'in CSV'sini seç.");

  const goodreads = [...texts.values()].find(looksLikeGoodreads);
  if (goodreads) return readGoodreads(goodreads);
  if (looksLikeLetterboxd(texts)) return readLetterboxd(texts);
  throw new UploadError("Bu bir Letterboxd ya da Goodreads dosyasına benzemiyor.");
}
