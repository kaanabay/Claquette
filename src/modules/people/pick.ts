import type { LocalCandidate } from "@/modules/lists/random-pick";
import type { ProfileFinish } from "./queries";

/**
 * What a person finished, as "Bana bir şey seç" weighs it on their profile: left out when the viewer finished
 * it too (`finished`). On one's own profile nothing is, and the pick suggests something to watch again.
 */
export const finishPickCandidates = (rows: readonly ProfileFinish[], finished: ReadonlySet<string>): LocalCandidate[] =>
  rows.map((row) => ({
    key: row.mediaItemId,
    media: row.media,
    type: row.type,
    open: row.href ? { href: row.href, label: row.source.kind === "shared" ? "Ögeyi aç" : "Listeyi aç" } : null,
    listTitle: null,
    externalUrl: null,
    filterKey: row.filterKey,
    finished: finished.has(row.media.id),
  }));
