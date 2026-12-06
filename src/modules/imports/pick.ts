// Which of the titles a source found is the one an export names (pure). A match is taken only when it
// is plain: the same name (case, accents and punctuation aside) and the same year, or for a book the
// same name and a shared author. Anything else waits for the person to pick ("uncertain").
import { titleFold } from "@/modules/media/providers/matching";
import type { FoundTitle } from "@/modules/media/providers/types";

export type Picked = { status: "matched" | "uncertain" | "missing"; choice: FoundTitle | null; candidates: FoundTitle[] };

/** How many titles the person picks from. */
export const CANDIDATES = 4;

const matched = (choice: FoundTitle): Picked => ({ status: "matched", choice, candidates: [] });

/** Likely ones first, then the source's own order. */
function uncertain(likely: readonly FoundTitle[], found: readonly FoundTitle[]): Picked {
  const candidates = [...new Map([...likely, ...found].map((title) => [title.externalId, title])).values()].slice(0, CANDIDATES);
  return candidates.length > 0 ? { status: "uncertain", choice: null, candidates } : { status: "missing", choice: null, candidates: [] };
}

const sameName = (found: FoundTitle, folded: string) =>
  titleFold(found.title) === folded || (found.originalTitle !== null && titleFold(found.originalTitle) === folded);

/** A film by name and year: one with both (or the year a year off, alone) is it. */
export function pickFilm(found: readonly FoundTitle[], title: string, year: number | null): Picked {
  const folded = titleFold(title);
  const same = found.filter((candidate) => sameName(candidate, folded));
  if (year === null) return same.length === 1 ? matched(same[0]) : uncertain(same, found);
  const exact = same.filter((candidate) => candidate.year === year);
  if (exact.length === 1) return matched(exact[0]);
  if (exact.length > 1) return uncertain(exact, found);
  const near = same.filter((candidate) => candidate.year !== null && Math.abs(candidate.year - year) <= 1);
  return near.length === 1 ? matched(near[0]) : uncertain(near.length > 0 ? near : same, found);
}

/** "Dune: Çöl Gezegeni" → "dune": a subtitle varies between editions. */
const mainTitle = (title: string) => titleFold(title.split(/[:(]/, 1)[0] ?? title);

const authorWords = (names: readonly string[]) =>
  new Set(
    names
      .flatMap((name) => titleFold(name).split(" "))
      .filter((word) => word.length >= 3),
  );

/**
 * A book by name and authors: the first edition (Turkish ones come first) with the same name, or the
 * same name before a subtitle, and a shared author word. Editions of one book are one match.
 */
export function pickBook(found: readonly FoundTitle[], title: string, creators: readonly string[]): Picked {
  const folded = titleFold(title);
  const main = mainTitle(title);
  const wanted = authorWords(creators);
  const same = found.filter((candidate) => {
    if (titleFold(candidate.title) !== folded && mainTitle(candidate.title) !== main) return false;
    const theirs = authorWords(candidate.creators);
    return wanted.size === 0 || theirs.size === 0 || [...wanted].some((word) => theirs.has(word));
  });
  return same.length > 0 ? matched(same[0]) : uncertain([], found);
}
