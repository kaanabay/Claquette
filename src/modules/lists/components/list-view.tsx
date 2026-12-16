"use client";

import { CalendarDays, ExternalLink } from "lucide-react";
import Link from "next/link";
import { ShowMore } from "@/components/fold";
import { FilterItem, matchesFilter, useItemFilter } from "@/components/item-filter";
import { EmptyState } from "@/components/ui/misc";
import { formatShortDate } from "@/lib/short-date";
import { cn } from "@/lib/utils";
import { ItemPageLink, itemHref } from "@/modules/items/components/item-page-link";
import { ListenLinks } from "@/modules/media/components/listen-links";
import { MediaCover } from "@/modules/media/components/media-cover";
import { mediaFilterKey } from "@/modules/media/filter-key";
import { isMusic } from "@/modules/media/music";
import { MediaTitle } from "@/modules/media/components/media-title";
import { formatTitle, nativeTitle } from "@/modules/media/titles";
import type { ListLayout } from "../domain";
import type { ListPageData } from "../queries";
import { AddToListMenu } from "./add-to-list";
import { PosterGrid } from "./poster-grid";

type Item = ListPageData["items"][number];

/** How many items a long list shows at first. */
const FIRST = 50;

/**
 * Read-only list for visitors (a friend opening a shared link), in the layout picked for it: full rows,
 * compact rows, or covers that open the full row in a dialog. Rank numbers only in the list's own order;
 * searched or filtered by type, the items keep their numbers. A signed-in visitor (`canAdd`) can put any
 * of them on a list of their own ("Listeme ekle").
 */
export function ListView({
  items,
  isRanked,
  manual,
  canAdd,
  layout,
}: {
  items: ListPageData["items"];
  isRanked: boolean;
  manual: boolean;
  canAdd: boolean;
  layout: ListLayout;
}) {
  const filter = useItemFilter();
  if (items.length === 0) {
    return <EmptyState title="Bu liste henüz boş" />;
  }
  const rankOf = (index: number) => (isRanked && manual ? index + 1 : null);

  if (layout === "posters") {
    const ranks = new Map(items.map((item, index) => [item.id, rankOf(index)]));
    // Every cover at once: they load as they come into view.
    return (
      <PosterGrid
        items={items.filter((item) => matchesFilter(filter, mediaFilterKey(item.media)))}
        rank={(item) => ranks.get(item.id) ?? null}
        detail={(item, headingId) => (
          <div className="flex items-start gap-3 sm:gap-4">
            <ItemDetails item={item} canAdd={canAdd} headingId={headingId} />
          </div>
        )}
      />
    );
  }

  const compact = layout === "compact";
  return (
    <ShowMore initial={FIRST} items={items.map((item) => ({ ...mediaFilterKey(item.media), id: item.id }))} as="ol" className={cn("flex flex-col", compact ? "gap-1.5" : "gap-3")}>
      {items.map((item, index) => {
        const rank = rankOf(index);
        return (
          <FilterItem key={item.id} filterKey={mediaFilterKey(item.media)}>
            {compact ? (
              <li id={`item-${item.id}`} data-highlight-id={item.id} className="flex scroll-mt-24 items-center gap-2 rounded-lg border bg-card px-2 py-1.5 shadow-xs sm:gap-3">
                {rank !== null ? <span className="w-6 shrink-0 text-right font-semibold tabular-nums text-primary">{rank}</span> : null}
                <MediaCover src={item.media.imageUrl} title={formatTitle(item.media)} icon={item.type.icon} className="w-8" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium leading-snug">
                    <ItemName item={item} linked={canAdd} />
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{metaOf(item)}</p>
                  {item.note ? <p className="truncate text-xs italic text-muted-foreground">“{item.note}”</p> : null}
                </div>
                {canAdd ? (
                  <>
                    <ItemPageLink mediaItemId={item.media.id} title={formatTitle(item.media)} compact />
                    <AddToList item={item} />
                  </>
                ) : null}
              </li>
            ) : (
              <li id={`item-${item.id}`} data-highlight-id={item.id} className="flex scroll-mt-24 items-start gap-3 rounded-xl border bg-card p-3 shadow-xs sm:gap-4">
                {rank !== null ? <span className="w-8 shrink-0 pt-1 text-right text-2xl font-semibold tabular-nums text-primary">{rank}</span> : null}
                <ItemDetails item={item} canAdd={canAdd} />
              </li>
            )}
          </FilterItem>
        );
      })}
    </ShowMore>
  );
}

const metaOf = (item: Item) => `${item.type.icon} ${item.type.label}${item.media.year ? ` · ${item.media.year}` : ""}`;

/** The full row's content: cover, names, what it is, the day, the owner's note and where to find it. */
function ItemDetails({ item, canAdd, headingId }: { item: Item; canAdd: boolean; headingId?: string }) {
  const meta = [item.media.year, item.media.creators.slice(0, 3).join(", ")].filter(Boolean).join(" · ");
  const Title = headingId ? "h2" : "p";
  return (
    <>
      <MediaCover src={item.media.imageUrl} title={formatTitle(item.media)} icon={item.type.icon} className="w-16 sm:w-20" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Title id={headingId} className="font-semibold leading-snug">
          <ItemName item={item} linked={canAdd && !headingId} />
        </Title>
        {nativeTitle(item.media) ? <p className="text-xs text-muted-foreground">{nativeTitle(item.media)}</p> : null}
        <p className="text-xs text-muted-foreground">
          {item.type.icon} {item.type.label}
          {meta ? ` · ${meta}` : ""}
        </p>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <CalendarDays className="size-3" /> {formatShortDate(item.addedAt)}
        </p>
        {item.note ? <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-sm italic text-muted-foreground">“{item.note}”</p> : null}
        {/* Signed in, the item's own page (a signed-out visitor has none to open). */}
        {canAdd ? <ItemPageLink mediaItemId={item.media.id} title={formatTitle(item.media)} className="mt-1 w-fit" /> : null}
        {isMusic(item.media.mediaType) ? (
          <ListenLinks media={item.media} className="mt-1 text-xs" />
        ) : item.media.externalUrl ? (
          <a
            href={item.media.externalUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-1 flex w-fit items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            <ExternalLink className="size-3" /> Kaynakta aç
          </a>
        ) : null}
      </div>
      {canAdd ? <AddToList item={item} className="-mt-1 -mr-1" /> : null}
    </>
  );
}

/** The item's name; for a signed-in visitor, a link to its own page. */
function ItemName({ item, linked }: { item: Item; linked: boolean }) {
  if (!linked) return <MediaTitle media={item.media} />;
  return (
    <Link href={itemHref(item.media.id)} prefetch={false} className="hover:underline">
      <MediaTitle media={item.media} />
    </Link>
  );
}

function AddToList({ item, className }: { item: Item; className?: string }) {
  return (
    <AddToListMenu
      item={{ mediaItemId: item.media.id, mediaType: item.media.mediaType, title: formatTitle(item.media) }}
      holding={item.onMyLists}
      className={className}
    />
  );
}
