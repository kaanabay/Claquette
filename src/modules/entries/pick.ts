import type { LocalCandidate } from "@/modules/lists/random-pick";
import { entryFilterKey } from "./filter-key";
import type { EntryCard } from "./queries";

type TypeOf = (mediaType: string) => { icon: string; label: string };

/**
 * A shared list's items as "Bana bir şey seç" weighs them (a list's page, the home page): left out when the
 * viewer finished the catalog item anywhere (`finished`), finished or skipped it here, or the item was dropped.
 * Each card once; the search finds them as it finds the cards (`withList` where the cards name their list).
 */
export function entryPickCandidates(cards: readonly EntryCard[], finished: ReadonlySet<string>, typeOf: TypeOf, withList = false): LocalCandidate[] {
  const seen = new Set<string>();
  return cards.flatMap((card) => {
    if (seen.has(card.id)) return [];
    seen.add(card.id);
    const status = card.mine?.status;
    return [
      {
        key: card.id,
        media: card.media,
        type: typeOf(card.media.mediaType),
        open: { href: `/entries/${card.id}`, label: "Ögeyi aç" },
        listTitle: withList ? card.challengeTitle : null,
        externalUrl: null,
        filterKey: entryFilterKey(card, withList),
        finished: card.state.category === "dropped" || status === "completed" || status === "skipped" || finished.has(card.media.id),
      },
    ];
  });
}

/** A media type's icon and name from the catalog's list of types (`listMediaTypes`), with a plain fallback. */
export function typeLookup(types: readonly { slug: string; icon: string; label: string }[]): TypeOf {
  const bySlug = new Map(types.map((type) => [type.slug, { icon: type.icon, label: type.label }]));
  return (mediaType) => bySlug.get(mediaType) ?? { icon: "✨", label: mediaType };
}
