import type { LocalCandidate } from "@/modules/lists/random-pick";
import type { DiaryRow } from "./queries";

/**
 * A diary's items as "Bana bir şey seç" weighs them: each catalog item once (its latest row), left out when
 * in `finished`. On one's own diary nothing is, and the pick suggests something to watch again.
 */
export function diaryPickCandidates(rows: readonly DiaryRow[], finished: ReadonlySet<string>): LocalCandidate[] {
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    if (seen.has(row.media.id)) return [];
    seen.add(row.media.id);
    const { source } = row;
    return [
      {
        // The page lights up a diary row by its id; a shared list's finish opens its card.
        key: source.kind === "diary" ? source.id : source.entryId,
        media: row.media,
        type: row.type,
        open:
          source.kind === "shared"
            ? { href: `/entries/${source.entryId}`, label: "Ögeyi aç" }
            : source.listId
              ? { href: `/lists/${source.listId}`, label: "Listeyi aç" }
              : source.shared[0]
                ? { href: `/entries/${source.shared[0].entryId}`, label: "Ögeyi aç" }
                : null,
        listTitle: null,
        externalUrl: null,
        filterKey: row.filterKey,
        finished: finished.has(row.media.id),
      },
    ];
  });
}
