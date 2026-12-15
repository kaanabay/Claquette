// "İzledim" on a personal list, as pure rules. A mark belongs to the person and the catalog item, not
// to the list: it is a row of their diary (src/modules/diary), the film shows as watched in every list
// of theirs that holds it, and it stays on their profile after it leaves the list. The shared lists
// keep their own progress (entry_progress); both count as finished, and a page that says "finished"
// reads both. Who else sees a mark: `entryIsVisible` (diary/domain.ts).

/** How the "İzledim" dialog starts on a list: as the owner chose last time there, if they asked to remember. */
export function finishDefaults(remembered: boolean | null): { remove: boolean; remember: boolean } {
  return { remove: remembered === true, remember: remembered !== null };
}

/** What a list remembers after a mark: the choice when asked to, nothing (null) otherwise. */
export const rememberedChoice = (remove: boolean, remember: boolean): boolean | null => (remember ? remove : null);

// Where a finished item goes, as the notice says it.
const COLLECTION: Record<string, string> = {
  book: "okuduklarına",
  movie: "izlediklerine",
  tv: "izlediklerine",
  album: "dinlediklerine",
  song: "dinlediklerine",
  podcast: "dinlediklerine",
  game: "oynadıklarına",
};

/** "“Stalker” izlediklerine eklendi." (and "ve listeden çıkarıldı" when it left the list). */
export function finishedNotice(title: string, mediaType: string, removed: boolean): string {
  return `“${title}” ${COLLECTION[mediaType] ?? "bitirdiklerine"} eklendi${removed ? " ve listeden çıkarıldı" : ""}.`;
}

/**
 * The notice's word for the lists a watch took items off by themselves: "“İzlenecekler” listenden çıktı.",
 * "“A” ve “B” listelerinden de çıktı." (`also`: after the notice of the mark itself). Null: none.
 */
export function leftListsNotice(listTitles: readonly string[], also = false): string | null {
  const titles = [...new Set(listTitles)].map((title) => `“${title}”`);
  if (titles.length === 0) return null;
  const names = titles.length === 1 ? titles[0] : `${titles.slice(0, -1).join(", ")} ve ${titles.at(-1)}`;
  return `${names} ${titles.length === 1 ? "listenden" : "listelerinden"}${also ? " de" : ""} çıktı.`;
}

/** The notice's word for shared lists a watch finished the item in: "Ortak listede de işaretlendi: “A”." */
export function sharedFinishedNotice(challengeTitles: readonly string[]): string | null {
  const titles = [...new Set(challengeTitles)].map((title) => `“${title}”`);
  if (titles.length === 0) return null;
  return `${titles.length === 1 ? "Ortak listede" : "Ortak listelerde"} de işaretlendi: ${titles.join(", ")}.`;
}

/**
 * A finished item as its row shows it: the person's own mark (theirs to change) or a shared list's.
 * `finishedAt` is null for a mark whose date isn't known (finished elsewhere, imported without a day).
 */
export type ItemFinish = { finishedAt: Date | null; marked: boolean; entryId: string | null; challengeTitle: string | null };

type SharedFinish = { entryId: string; challengeTitle: string; finishedAt: Date };

/** The person's mark wins (it is the one they can change); else the shared list where they finished it last. */
export function itemFinish(mark: { finishedAt: Date | null } | undefined, shared: readonly SharedFinish[]): ItemFinish | null {
  const latest = shared.reduce<SharedFinish | null>((best, row) => (best && best.finishedAt >= row.finishedAt ? best : row), null);
  if (mark) return { finishedAt: mark.finishedAt, marked: true, entryId: latest?.entryId ?? null, challengeTitle: latest?.challengeTitle ?? null };
  return latest ? { finishedAt: latest.finishedAt, marked: false, entryId: latest.entryId, challengeTitle: latest.challengeTitle } : null;
}

const timeOf = (date: Date | null) => date?.getTime() ?? Number.NEGATIVE_INFINITY;

/**
 * One row per catalog item, its latest finish, newest first: watching something again moves it up.
 * A finish without a date is older than any dated one.
 */
export function latestFinishes<T extends { mediaItemId: string; finishedAt: Date | null }>(rows: readonly T[]): T[] {
  const latest = new Map<string, T>();
  for (const row of rows) {
    const known = latest.get(row.mediaItemId);
    if (!known || timeOf(row.finishedAt) > timeOf(known.finishedAt)) latest.set(row.mediaItemId, row);
  }
  return [...latest.values()].sort((a, b) => timeOf(b.finishedAt) - timeOf(a.finishedAt));
}
