"use client";

// Searching and filtering a page's items in place, without a round trip: the page wraps its item
// sections in ItemFilterProvider and shows ItemFilterBar; every item reads the filter through
// FilterItem (EntryCard does it itself) with its FilterKey, so sections, folds (components/fold.tsx)
// and counts follow along. Outside a provider nothing is filtered. A page of dated, rated items (the diary)
// also narrows them by day, rating and person (`Facets`; the keys give `day`, `rating`, `people`).

import { Search, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { matchesWords, searchWords, type FilterKey } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import { Input } from "./ui/fields";
import { highlight } from "./ui/highlight";

/** A day filter: a year (and a month of it, "03"), or the items without a day. */
export type DayFacet = { year: string; month: string | null } | "undated";
/** A rating filter: one rating, any rating, or none. */
export type RatingFacet = number | "rated" | "unrated";
/** The day, rating and person filters as chosen; `person` as typed. */
export type Facets = { day: DayFacet | null; rating: RatingFacet | null; person: string };
export const NO_FACETS: Facets = { day: null, rating: null, person: "" };

/** `person`: the words typed, folded; an item matches when one of its people holds them all. */
export type ItemFilter = {
  type: string | null;
  words: readonly string[];
  day?: DayFacet | null;
  rating?: RatingFacet | null;
  person?: readonly string[];
};

type FilterState = {
  filter: ItemFilter;
  query: string;
  facets: Facets;
  setType: (type: string | null) => void;
  setQuery: (query: string) => void;
  setFacets: (facets: Facets) => void;
};

const FilterContext = createContext<FilterState | null>(null);
/** Where the page asks its sections to bring an item out (`useShowItem`, `useRevealListener`). */
const RevealContext = createContext<EventTarget | null>(null);
const REVEAL = "reveal";

export function ItemFilterProvider({ children }: { children: ReactNode }) {
  const [type, setType] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [facets, setFacets] = useState<Facets>(NO_FACETS);
  const [reveals] = useState(() => new EventTarget());
  const state = useMemo(
    () => ({
      filter: { type, words: searchWords(query), day: facets.day, rating: facets.rating, person: searchWords(facets.person) },
      query,
      facets,
      setType,
      setQuery,
      setFacets,
    }),
    [type, query, facets],
  );
  return (
    <FilterContext.Provider value={state}>
      <RevealContext.Provider value={reveals}>{children}</RevealContext.Provider>
    </FilterContext.Provider>
  );
}

/**
 * Shows an item of the page (by its `data-highlight-id`) and lights it up, wherever it is: the folds holding
 * it open and the long lists holding it show it (`useRevealListener`). `onMissing` runs if it never shows.
 */
export function useShowItem(): (id: string, onMissing?: () => void) => void {
  const reveals = useContext(RevealContext);
  return useCallback(
    (id: string, onMissing?: () => void) =>
      highlight([id], { wait: 1500, reveal: () => reveals?.dispatchEvent(new CustomEvent(REVEAL, { detail: id })), onMissing }),
    [reveals],
  );
}

/**
 * Shows the item a link points at (`#item-<id>`, e.g. "Listede göster" from elsewhere) and lights it up, also
 * past "Daha fazla göster" or in a folded section: on its own the browser only scrolls to what the page shows.
 */
export function ShowLinkedItem() {
  const showItem = useShowItem();
  useEffect(() => {
    function show() {
      const match = /^#item-(.+)$/.exec(window.location.hash);
      if (match) showItem(decodeURIComponent(match[1]));
    }
    show();
    window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, [showItem]);
  return null;
}

/** Hears the page asking for an item (`useShowItem`): a section that hides it brings it out. Nothing outside a provider. */
export function useRevealListener(onReveal: (id: string) => void) {
  const reveals = useContext(RevealContext);
  const latest = useRef(onReveal);
  useEffect(() => {
    latest.current = onReveal;
  });
  useEffect(() => {
    if (!reveals) return;
    const listener = (event: Event) => latest.current((event as CustomEvent<string>).detail);
    reveals.addEventListener(REVEAL, listener);
    return () => reveals.removeEventListener(REVEAL, listener);
  }, [reveals]);
}

/** The page's filter; null outside a filtered page. */
export function useItemFilter(): ItemFilter | null {
  return useContext(FilterContext)?.filter ?? null;
}

/** The page's filter with what changes it (a page's own filter controls); null outside a filtered page. */
export function useFilterControls(): FilterState | null {
  return useContext(FilterContext);
}

const hasFacets = (filter: ItemFilter) => Boolean(filter.day || (filter.rating !== undefined && filter.rating !== null) || filter.person?.length);

export const isFiltering = (filter: ItemFilter | null): filter is ItemFilter =>
  filter !== null && (filter.type !== null || filter.words.length > 0 || hasFacets(filter));

const isSearching = (filter: ItemFilter | null) => filter !== null && filter.words.length > 0;

/**
 * What the page looks for beyond a type, as one string ("" for nothing): a search or the day, rating and
 * person filters. Folds holding a match open for it (a type alone leaves them as they are).
 */
export function lookingFor(filter: ItemFilter | null): string {
  if (!filter || (filter.words.length === 0 && !hasFacets(filter))) return "";
  return JSON.stringify([filter.words, filter.day ?? null, filter.rating ?? null, filter.person ?? []]);
}

function matchesDay(facet: DayFacet, day: string | null | undefined): boolean {
  if (day === undefined) return false;
  if (facet === "undated") return day === null;
  return day !== null && day.startsWith(facet.month ? `${facet.year}-${facet.month}-` : `${facet.year}-`);
}

function matchesRating(facet: RatingFacet, rating: number | null | undefined): boolean {
  if (rating === undefined) return false;
  if (facet === "rated") return rating !== null;
  if (facet === "unrated") return rating === null;
  return rating === facet;
}

/**
 * Whether an item passes: of the chosen type (items without a type always are; a card with `types`
 * when it holds that type), of the chosen day, rating and person (an item that doesn't say is not),
 * holding every word searched.
 */
export function matchesFilter(filter: ItemFilter | null, key: FilterKey): boolean {
  if (!isFiltering(filter)) return true;
  if (filter.type !== null) {
    if (key.types !== undefined ? !key.types.includes(filter.type) : key.type !== undefined && key.type !== filter.type) return false;
  }
  if (filter.day && !matchesDay(filter.day, key.day)) return false;
  if (filter.rating !== undefined && filter.rating !== null && !matchesRating(filter.rating, key.rating)) return false;
  const person = filter.person ?? [];
  if (person.length > 0 && !key.people?.some((name) => matchesWords(name, person))) return false;
  return filter.words.length === 0 || (key.text !== undefined && matchesWords(key.text, filter.words));
}

export type TypeCount = { slug: string; label: string; icon?: string; count: number };

const chip = (selected: boolean) =>
  cn(
    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors hover:bg-muted",
    selected && "border-primary bg-accent font-medium",
  );

/**
 * The search box ("Bu sayfada ara") and, when the items are of two types or more, chips that filter
 * them by type. `items` are the page's items (each once), to say how many match. Hidden for fewer
 * than two items: there is nothing to look for. "Tümü" counts the items; where one item holds several
 * types (list cards) the type counts overlap.
 */
export function ItemFilterBar({
  items,
  types = [],
  searchLabel = "Bu sayfada ara",
  className,
  children,
}: {
  items: readonly FilterKey[];
  types?: readonly TypeCount[];
  /** Names the box where a page has more than one ("Bitirdiklerinde ara"). */
  searchLabel?: string;
  className?: string;
  /** A page's own filters (the diary's day, rating and person), under the search box, above the count. */
  children?: ReactNode;
}) {
  const state = useContext(FilterContext);
  if (!state || items.length < 2) return null;
  const { filter, query, setType, setQuery } = state;
  const matches = isFiltering(filter) ? items.filter((key) => matchesFilter(filter, key)).length : null;
  const total = items.length;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <div role="search" className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
            }}
            placeholder={searchLabel}
            aria-label={searchLabel}
            className="pr-9 pl-9 [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Aramayı temizle"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        {types.length >= 2 ? (
          <div role="group" aria-label="Türe göre süz" className="flex flex-wrap items-center gap-2">
            <button type="button" aria-pressed={filter.type === null} className={chip(filter.type === null)} onClick={() => setType(null)}>
              Tümü <span className="text-muted-foreground">{total}</span>
            </button>
            {types.map((type) => (
              <button
                key={type.slug}
                type="button"
                aria-pressed={filter.type === type.slug}
                className={chip(filter.type === type.slug)}
                onClick={() => setType(filter.type === type.slug ? null : type.slug)}
              >
                {type.icon ? <span aria-hidden>{type.icon}</span> : null}
                {type.label} <span className="text-muted-foreground">{type.count}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {children}
      {matches !== null ? (
        <p role="status" className="text-xs text-muted-foreground">
          {matches === 0 ? "Eşleşen yok." : `${matches} sonuç`}
        </p>
      ) : null}
    </div>
  );
}

/** Renders its item only while it matches the filter. */
export function FilterItem({ filterKey, children }: { filterKey: FilterKey; children: ReactNode }) {
  return matchesFilter(useItemFilter(), filterKey) ? children : null;
}

/** A group of items (a round, a section) shown only while one of them matches; always while nothing is filtered. */
export function FilterGroup({ items, children }: { items: readonly FilterKey[]; children: ReactNode }) {
  const filter = useItemFilter();
  if (!isFiltering(filter)) return children;
  return items.some((key) => matchesFilter(filter, key)) ? children : null;
}

/** How many of these items match the filter (all of them while nothing is filtered). */
export function FilteredCount({ items }: { items: readonly FilterKey[] }) {
  const filter = useItemFilter();
  return items.filter((key) => matchesFilter(filter, key)).length;
}

/** Says so when the filter leaves none of these items (a section's own empty state covers no items at all). */
export function FilterEmpty({ items, message, className }: { items: readonly FilterKey[]; message?: string; className?: string }) {
  const filter = useItemFilter();
  if (!isFiltering(filter) || items.length === 0 || items.some((key) => matchesFilter(filter, key))) return null;
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      {message ?? (isSearching(filter) ? "Aramaya uyan öge yok." : hasFacets(filter) ? "Seçtiklerine uyan öge yok." : "Bu türde öge yok.")}
    </p>
  );
}
