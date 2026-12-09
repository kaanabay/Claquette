// Personal lists: pure rules (no I/O).

export const LIST_VISIBILITIES = ["private", "contacts", "public"] as const;
export type ListVisibility = (typeof LIST_VISIBILITIES)[number];

export const VISIBILITY_LABEL: Record<ListVisibility, string> = { private: "Gizli", contacts: "Kişilerim", public: "Herkese açık" };

/**
 * Who is looking at a person's list (or a mark on it): the person, someone who shares a group with them
 * ("kişileri", signed in), or anyone else (signed out, or the site admin outside their groups).
 */
export type Viewer = "owner" | "contact" | "anyone";

// A list holds a whole Letterboxd watchlist or Goodreads shelf. The cap keeps a reorder request (every
// item's id) well under the Server Action body limit.
export const MAX_LIST_ITEMS = 5000;

/** Public lists are open to anyone with the link (even signed out), "kişilerim" ones to the owner's contacts, private ones to the owner. */
export function canViewList(visibility: ListVisibility, viewer: Viewer): boolean {
  return viewer === "owner" || visibility === "public" || (visibility === "contacts" && viewer === "contact");
}

/** How a list's items look: full rows, compact rows, or a grid of covers ("Afişler"). */
export const LIST_LAYOUTS = ["rows", "compact", "posters"] as const;
export type ListLayout = (typeof LIST_LAYOUTS)[number];
export const LIST_LAYOUT_LABEL: Record<ListLayout, string> = { rows: "Ayrıntılı", compact: "Kompakt", posters: "Afişler" };
export const isListLayout = (value: unknown): value is ListLayout => LIST_LAYOUTS.includes(value as ListLayout);

/**
 * The layout a viewer sees: a one-off pick in the address first, then their own saved one (a visitor's),
 * then the owner's.
 */
export function layoutFor(owners: ListLayout, saved: ListLayout | null, picked: ListLayout | undefined): ListLayout {
  return picked ?? saved ?? owners;
}

/** How "Listelerim" orders the lists (the person's choice, also their profile's and the "Listeme ekle" menu's). */
export const LISTS_ORDERS = ["updated", "manual", "created", "title"] as const;
export type ListsOrder = (typeof LISTS_ORDERS)[number];
export const LISTS_ORDER_LABEL: Record<ListsOrder, string> = {
  updated: "Son değişen önce",
  manual: "Elle (sürükle-bırak)",
  created: "Yeni açılan önce",
  title: "Başlık (A–Z)",
};

const listTitles = new Intl.Collator("tr", { sensitivity: "base", numeric: true });

/**
 * Lists in the person's order. By hand: their saved places, lists made since first (newest first). Ties
 * (and titles) go by name, in Turkish.
 */
export function orderLists<T extends { title: string; position: number | null; createdAt: Date; updatedAt: Date }>(
  rows: readonly T[],
  order: ListsOrder,
): T[] {
  const byTitle = (a: T, b: T) => listTitles.compare(a.title, b.title);
  const compare: Record<ListsOrder, (a: T, b: T) => number> = {
    updated: (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || byTitle(a, b),
    created: (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || byTitle(a, b),
    title: byTitle,
    manual: (a, b) => {
      if (a.position === null || b.position === null) {
        if (a.position !== b.position) return a.position === null ? -1 : 1;
        return b.createdAt.getTime() - a.createdAt.getTime();
      }
      return a.position - b.position || byTitle(a, b);
    },
  };
  return [...rows].sort(compare[order]);
}

/** A reorder request must name exactly the list's items, each once. */
export function isSameItemSet(current: readonly string[], requested: readonly string[]): boolean {
  if (current.length !== requested.length || new Set(requested).size !== requested.length) return false;
  const known = new Set(current);
  return requested.every((id) => known.has(id));
}

const NOUNS: Record<string, string> = {
  book: "kitap",
  movie: "film",
  tv: "dizi",
  album: "albüm",
  song: "şarkı",
  podcast: "podcast",
  game: "oyun",
};

/** How an item of the type is counted and called: "film", "albüm"; null for types without a word. */
export const typeNoun = (mediaType: string): string | null => NOUNS[mediaType] ?? null;

/** "10 film", "3 kitap · 2 film"; mixed lists with many types simply count items. */
export function describeItemCounts(counts: readonly { mediaType: string; total: number }[]): string {
  const byNoun = new Map<string, number>();
  for (const { mediaType, total } of counts) {
    if (total <= 0) continue;
    const noun = NOUNS[mediaType] ?? "öge";
    byNoun.set(noun, (byNoun.get(noun) ?? 0) + total);
  }
  if (byNoun.size === 0) return "Henüz boş";
  const sum = [...byNoun.values()].reduce((a, b) => a + b, 0);
  if (byNoun.size > 3) return `${sum} öge`;
  return [...byNoun.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([noun, total]) => `${total} ${noun}`)
    .join(" · ");
}

/** A personal list an item can go on ("Listeme ekle"), and the item's row there if the list holds it already. */
export type ListTarget = { id: string; title: string; itemId: string | null };

/**
 * "Listeme ekle" offers the person's lists outside the archive, in the order given (the person's
 * order of "Listelerim"); archived ones stay out, so many old lists don't swell the menu, and are only counted.
 */
export function addTargetsOf(rows: readonly { id: string; title: string; archived: boolean; itemId: string | null }[]): {
  lists: ListTarget[];
  archived: number;
} {
  return {
    lists: rows.filter((row) => !row.archived).map(({ id, title, itemId }) => ({ id, title, itemId })),
    archived: rows.filter((row) => row.archived).length,
  };
}

/**
 * What "Listeme ekle" says when it has no list to offer; the menu then shows its "Yeni liste" field at
 * once. Archived lists get a link to "Listelerim", where they come out of the archive.
 * `besides`: the menu is on one of the person's lists.
 */
export function noTargetsNote(archived: number, besides: boolean): { text: string; link: string | null } {
  const text = archived > 0 ? `Arşiv dışında ${besides ? "başka " : ""}listen yok.` : besides ? "Başka listen yok." : "Henüz listen yok.";
  return { text, link: archived > 0 ? "Listelerim" : null };
}

/** The notice after "Listeme ekle": "“Dune”, “İzlenecekler” listesine eklendi." */
export const addedToListNotice = (title: string, listTitle: string) => `“${title}”, “${listTitle}” listesine eklendi.`;

/**
 * The mark on "Listeme ekle" when the viewer keeps the item already, given the lists' titles (outside the
 * archive, newest change first): "“İzlenecekler” listende", "“A” ve “B” listelerinde", "“A”, “B” ve 2 başka
 * listende". Null when no list holds it.
 */
export function holdingNote(titles: readonly string[]): string | null {
  const quoted = titles.map((title) => `“${title}”`);
  if (quoted.length === 0) return null;
  if (quoted.length === 1) return `${quoted[0]} listende`;
  if (quoted.length <= 3) return `${quoted.slice(0, -1).join(", ")} ve ${quoted.at(-1)} listelerinde`;
  return `${quoted.slice(0, 2).join(", ")} ve ${quoted.length - 2} başka listende`;
}

/** The notice after "Yeni liste" in "Listeme ekle": "“Dune”, yeni “Bakılacaklar” listesine eklendi." */
export const newListNotice = (title: string, listTitle: string) => `“${title}”, yeni “${listTitle}” listesine eklendi.`;
