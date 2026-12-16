"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarDays, ExternalLink, GripVertical, MoreHorizontal, NotebookPen, Send, Trash, Tv } from "lucide-react";
import Link from "next/link";
import { useActionState, useId, useState, useTransition, type ReactNode } from "react";
import { isFiltering, matchesFilter, useItemFilter, useRevealListener } from "@/components/item-filter";
import { Menu } from "@/components/menu";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/fields";
import { FormMessage } from "@/components/ui/form-message";
import { highlight } from "@/components/ui/highlight";
import { SubmitButton } from "@/components/ui/submit-button";
import { toast } from "@/components/ui/toaster";
import type { ActionState } from "@/lib/action-state";
import { formatShortDate, toDayValue } from "@/lib/short-date";
import { cn } from "@/lib/utils";
import { ItemPageLink, itemHref } from "@/modules/items/components/item-page-link";
import { MediaCover } from "@/modules/media/components/media-cover";
import { MediaTitle } from "@/modules/media/components/media-title";
import { mediaFilterKey } from "@/modules/media/filter-key";
import { listenLinks } from "@/modules/media/music";
import { formatTitle } from "@/modules/media/titles";
import type { SortKey } from "@/modules/media/sort";
import { WatchDialog } from "@/modules/watch/components/watch-dialog";
import { isWatchable } from "@/modules/watch/domain";
import {
  removeListItemAction,
  reorderListItemsAction,
  restoreListItemAction,
  updateListItemDateAction,
  updateListItemNoteAction,
} from "../actions";
import type { ListLayout } from "../domain";
import type { ListPageData } from "../queries";
import { ListTargets } from "./add-to-list";
import { FinishControl, type FinishSetting } from "./finish-control";
import { PosterGrid } from "./poster-grid";

type Item = ListPageData["items"][number];

/** How many items a long list shows at first, and how many more each press adds. */
const PAGE = 50;
type ShareTarget = ListPageData["shareTargets"][number];

/**
 * The owner's view of a list: drag the handle (or focus it and use the arrow keys) to reorder,
 * mark an item finished ("İzledim"), add a note, remove an item, suggest it to a shared list or put it
 * on another list of the owner's.
 * The new order is saved at once.
 * Searched or filtered by type, the items keep their numbers and dragging pauses (the order covers them all).
 * Sorted by date, name or year, a long list shows its first fifty, more on request; the hand-made order
 * shows them all, since dragging moves an item among every other.
 * The layout: full rows, compact rows (notes, dates and removing in the item's menu) or covers, each
 * opening the full row in a dialog (covers are not dragged).
 */
export function ListItemsEditor({
  listId,
  isRanked,
  sort,
  layout,
  items,
  shareTargets,
  finishing,
}: {
  listId: string;
  isRanked: boolean;
  layout: ListLayout;
  /** Dragging (and rank numbers) only make sense in the list's manual order. */
  sort: SortKey;
  items: Item[];
  shareTargets: ShareTarget[];
  /** What the owner asked this list to remember about "İzledim" (null: nothing). */
  finishing: FinishSetting;
}) {
  const manual = sort === "manual";
  const [limit, setLimit] = useState(PAGE);
  const filter = useItemFilter();
  const filtering = isFiltering(filter);
  const dndId = useId();
  const serverOrder = items.map((item) => item.id);
  const [order, setOrder] = useState(serverOrder);
  const [syncedWith, setSyncedWith] = useState(serverOrder.join());
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Items were added or removed on the server: start again from its order.
  if (serverOrder.join() !== syncedWith) {
    setSyncedWith(serverOrder.join());
    setOrder(serverOrder);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const previous = order;
    const next = arrayMove(order, order.indexOf(String(active.id)), order.indexOf(String(over.id)));
    setOrder(next);
    setError(null);
    startTransition(async () => {
      const result = await reorderListItemsAction(listId, next);
      if (result?.error) {
        setOrder(previous);
        setError(result.error);
      }
    });
  }

  const byId = new Map(items.map((item) => [item.id, item]));
  const visible = order.filter((id) => {
    const item = byId.get(id);
    return item !== undefined && matchesFilter(filter, mediaFilterKey(item.media));
  });
  const shown = manual || filtering ? visible : visible.slice(0, limit);
  // Asked for an item further down ("Bana bir şey seç"): show down to it.
  useRevealListener((itemId) => {
    const place = visible.indexOf(itemId);
    if (place >= limit) setLimit(Math.ceil((place + 1) / PAGE) * PAGE);
  });
  const rest = visible.length - shown.length;
  const rankOf = (id: string) => (isRanked && manual ? order.indexOf(id) + 1 : null);
  const Row = layout === "compact" ? CompactRow : SortableRow;
  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {filtering && manual && layout !== "posters" ? (
        <p className="text-xs text-muted-foreground">Arama ya da filtre açıkken sürükleyerek sıralanmaz; tümünü göstererek sırala.</p>
      ) : null}
      {layout === "posters" ? (
        <PosterGrid
          items={shown.map((id) => byId.get(id)!)}
          rank={(item) => rankOf(item.id)}
          finished={(item) => item.finish !== null}
          detail={(item, headingId) => (
            <div className="flex items-start gap-3 sm:gap-4">
              <ItemBody
                item={item}
                listId={listId}
                shareTargets={shareTargets}
                finishing={finishing}
                headingId={headingId}
                coverClassName="w-20"
              />
            </div>
          )}
        />
      ) : (
        <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={order} strategy={verticalListSortingStrategy}>
            <ol className={cn("flex flex-col", layout === "compact" ? "gap-1.5" : "gap-2")}>
              {shown.map((id) => (
                <Row
                  key={id}
                  item={byId.get(id)!}
                  listId={listId}
                  rank={rankOf(id)}
                  draggable={manual && !filtering}
                  shareTargets={shareTargets}
                  finishing={finishing}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}
      {rest > 0 ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => setLimit(limit + PAGE)} className="self-start">
          Daha fazla göster <span className="font-normal text-muted-foreground">({rest})</span>
        </Button>
      ) : null}
    </div>
  );
}

type RowProps = {
  item: Item;
  listId: string;
  rank: number | null;
  draggable: boolean;
  shareTargets: ShareTarget[];
  finishing: FinishSetting;
};

/** What dragging needs on a row, and its handle (or nothing, when the row is not dragged). */
function useSortableRow(item: Item, draggable: boolean) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: !draggable,
  });
  const handle = draggable ? (
    <button
      ref={setActivatorNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-label={`“${formatTitle(item.media)}” ögesinin yerini değiştir`}
      className="flex h-10 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing"
    >
      <GripVertical className="size-4" />
    </button>
  ) : null;
  return {
    handle,
    rowProps: {
      ref: setNodeRef,
      id: `item-${item.id}`,
      "data-highlight-id": item.id,
      style: { transform: CSS.Transform.toString(transform), transition },
    },
    isDragging,
  };
}

// The type leads, as on the visitor's page: an album and its title song share a name.
const metaOf = (item: Item) =>
  [`${item.type.icon} ${item.type.label}`, item.media.year, item.media.creators.slice(0, 2).join(", ")].filter(Boolean).join(" · ");

function SortableRow({ item, listId, rank, draggable, shareTargets, finishing }: RowProps) {
  const { handle, rowProps, isDragging } = useSortableRow(item, draggable);
  return (
    <li
      {...rowProps}
      className={cn(
        "flex scroll-mt-24 items-start gap-2 rounded-xl border bg-card p-2.5 shadow-xs target:ring-2 target:ring-primary sm:gap-3 sm:p-3",
        isDragging && "relative z-10 shadow-lg ring-2 ring-primary/40",
      )}
    >
      {handle}
      {rank !== null ? (
        <span className="w-6 shrink-0 pt-2 text-right text-lg font-semibold tabular-nums text-muted-foreground">{rank}</span>
      ) : null}
      <ItemBody item={item} listId={listId} shareTargets={shareTargets} finishing={finishing} coverClassName="w-12 sm:w-14" />
    </li>
  );
}

/**
 * The full row's content: cover, name, "İzledim", date and note, and removing and the item's menu. In a
 * row, or in the dialog a cover opens (`headingId` names the dialog).
 */
function ItemBody({
  item,
  listId,
  shareTargets,
  finishing,
  headingId,
  coverClassName,
}: {
  item: Item;
  listId: string;
  shareTargets: ShareTarget[];
  finishing: FinishSetting;
  headingId?: string;
  coverClassName: string;
}) {
  const meta = metaOf(item);
  const Title = headingId ? "h2" : "p";
  return (
    <>
      <MediaCover src={item.media.imageUrl} title={formatTitle(item.media)} icon={item.type.icon} className={coverClassName} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Title id={headingId} className="font-medium leading-snug">
          {headingId ? (
            <MediaTitle media={item.media} />
          ) : (
            <Link href={itemHref(item.media.id)} prefetch={false} className="hover:underline">
              <MediaTitle media={item.media} />
            </Link>
          )}
        </Title>
        {meta ? <p className={cn("text-xs text-muted-foreground", headingId ? "wrap-anywhere" : "truncate")}>{meta}</p> : null}
        {/* The item's own page sits beside "İzledim", not in the menu. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <FinishControl item={item} setting={finishing} />
          <ItemPageLink mediaItemId={item.media.id} title={formatTitle(item.media)} />
        </div>
        <DateEditor itemId={item.id} addedAt={item.addedAt} />
        <NoteEditor itemId={item.id} note={item.note} />
      </div>
      <div className="flex shrink-0 items-start">
        <RemoveButton item={item} />
        <ItemMenu item={item} listId={listId} shareTargets={shareTargets} />
      </div>
    </>
  );
}

/**
 * A compact row: the handle, cover, name and what it is in one or two lines, "İzledim" as an icon. The note
 * shows in a line; editing it, the date and removing are in the item's menu.
 */
function CompactRow({ item, listId, rank, draggable, shareTargets, finishing }: RowProps) {
  const { handle, rowProps, isDragging } = useSortableRow(item, draggable);
  const [editing, setEditing] = useState<"note" | "date" | null>(null);
  const { remove, pending } = useRemoveItem(item);
  const meta = [metaOf(item), formatShortDate(item.addedAt)].join(" · ");
  const menuButton = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted disabled:opacity-50";
  return (
    <li
      {...rowProps}
      className={cn(
        "flex scroll-mt-24 flex-col gap-2 rounded-lg border bg-card px-2 py-1.5 shadow-xs target:ring-2 target:ring-primary",
        isDragging && "relative z-10 shadow-lg ring-2 ring-primary/40",
      )}
    >
      <div className="flex items-center gap-2">
        {handle}
        {rank !== null ? <span className="w-6 shrink-0 text-right font-semibold tabular-nums text-muted-foreground">{rank}</span> : null}
        <MediaCover src={item.media.imageUrl} title={formatTitle(item.media)} icon={item.type.icon} className="w-8" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium leading-snug">
            <Link href={itemHref(item.media.id)} prefetch={false} className="hover:underline">
              <MediaTitle media={item.media} />
            </Link>
          </p>
          <p className="truncate text-xs text-muted-foreground">{meta}</p>
          {item.note ? <p className="truncate text-xs italic text-muted-foreground">“{item.note}”</p> : null}
        </div>
        <FinishControl item={item} setting={finishing} compact />
        <ItemPageLink mediaItemId={item.media.id} title={formatTitle(item.media)} compact />
        <ItemMenu
          item={item}
          listId={listId}
          shareTargets={shareTargets}
          actions={
            <>
              <button type="button" className={menuButton} onClick={() => setEditing("note")}>
                <NotebookPen className="size-3.5 text-muted-foreground" /> {item.note ? "Notu düzenle" : "Not ekle"}
              </button>
              <button type="button" className={menuButton} onClick={() => setEditing("date")}>
                <CalendarDays className="size-3.5 text-muted-foreground" /> Tarihi değiştir
              </button>
              <button type="button" className={cn(menuButton, "hover:text-destructive")} disabled={pending} onClick={remove}>
                <Trash className="size-3.5 text-muted-foreground" /> Listeden çıkar
              </button>
              <hr className="my-1" />
            </>
          }
        />
      </div>
      {editing === "note" ? <NoteForm itemId={item.id} note={item.note} done={() => setEditing(null)} /> : null}
      {editing === "date" ? <DateForm itemId={item.id} addedAt={item.addedAt} done={() => setEditing(null)} /> : null}
    </li>
  );
}

/** The item's date (when it was added, or watched, for a diary); the owner can move it to another day. */
function DateEditor({ itemId, addedAt }: { itemId: string; addedAt: Date }) {
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        title="Tarihi değiştir"
        className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <CalendarDays className="size-3" /> {formatShortDate(addedAt)}
      </button>
    );
  }
  return <DateForm itemId={itemId} addedAt={addedAt} done={() => setEditing(false)} />;
}

function DateForm({ itemId, addedAt, done }: { itemId: string; addedAt: Date; done: () => void }) {
  const [state, formAction] = useActionState(async (previous: ActionState, formData: FormData) => {
    const result = await updateListItemDateAction(previous, formData);
    if (!result?.error) done();
    return result;
  }, undefined);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="itemId" value={itemId} />
      <Input type="date" name="day" defaultValue={toDayValue(addedAt)} max={toDayValue(new Date())} required aria-label="Tarih" className="h-8 w-auto" />
      <SubmitButton size="sm">Kaydet</SubmitButton>
      <Button size="sm" variant="ghost" onClick={done}>
        Vazgeç
      </Button>
      <FormMessage state={state} className="text-xs" />
    </form>
  );
}

function NoteEditor({ itemId, note }: { itemId: string; note: string | null }) {
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <div className="flex flex-col items-start gap-1">
        {note ? <p className="whitespace-pre-wrap wrap-anywhere text-sm italic text-muted-foreground">“{note}”</p> : null}
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          <NotebookPen className="size-3" /> {note ? "Notu düzenle" : "Not ekle"}
        </button>
      </div>
    );
  }
  return <NoteForm itemId={itemId} note={note} done={() => setEditing(false)} />;
}

function NoteForm({ itemId, note, done }: { itemId: string; note: string | null; done: () => void }) {
  const [state, formAction] = useActionState(async (previous: ActionState, formData: FormData) => {
    const result = await updateListItemNoteAction(previous, formData);
    if (!result?.error) done();
    return result;
  }, undefined);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="itemId" value={itemId} />
      <Textarea name="note" defaultValue={note ?? ""} rows={2} maxLength={500} placeholder="ör. Neden bu sırada?" className="min-h-16" autoFocus />
      <div className="flex gap-2">
        <SubmitButton size="sm">Kaydet</SubmitButton>
        <Button size="sm" variant="ghost" onClick={done}>
          Vazgeç
        </Button>
      </div>
      <FormMessage state={state} className="text-xs" />
    </form>
  );
}

/** Removes at once; the notice that follows offers "Geri al" (with the note and the position). */
function useRemoveItem(item: Item) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await removeListItemAction(item.id);
      if ("error" in result) {
        setError(result.error);
        toast(result.error, { isError: true });
        return;
      }
      toast(`“${result.title}” listeden çıkarıldı.`, {
        action: {
          label: "Geri al",
          onClick: async () => {
            const restored = await restoreListItemAction(result.removed);
            if (restored?.error) toast(restored.error, { isError: true });
            else highlight([result.removed.id]);
          },
        },
      });
    });
  }
  return { remove, pending, error };
}

function RemoveButton({ item }: { item: Item }) {
  const { remove, pending, error } = useRemoveItem(item);
  return (
    <div className="flex max-w-40 flex-col items-end">
      <Button
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground hover:text-destructive"
        disabled={pending}
        onClick={remove}
        aria-label={`“${formatTitle(item.media)}” ögesini listeden çıkar`}
        title="Listeden çıkar"
      >
        <Trash className="size-4" />
      </Button>
      {error ? (
        <p role="alert" className="text-right text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ItemMenu({
  item,
  listId,
  shareTargets,
  actions,
}: {
  item: Item;
  listId: string;
  shareTargets: ShareTarget[];
  /** What a compact row keeps in the menu (note, date, removing), first. */
  actions?: ReactNode;
}) {
  const targets = shareTargets.filter(
    (target) => target.mediaTypes.length === 0 || target.mediaTypes.includes(item.media.mediaType),
  );
  // An album or a song opens where it is played; anything else on its source's page.
  const listen = listenLinks(item.media);
  const external =
    listen.length > 0
      ? listen.map((link) => ({ href: link.href, label: link.hint }))
      : item.media.externalUrl
        ? [{ href: item.media.externalUrl, label: "Kaynakta aç" }]
        : [];
  const [watching, setWatching] = useState(false);
  const watchable = isWatchable(item.media);
  return (
    <>
      <Menu
        className="shrink-0"
        trigger={<MoreHorizontal className="size-4" />}
        label={`“${formatTitle(item.media)}” için seçenekler`}
        summaryClassName="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
        panelClassName="mt-1 w-64"
      >
        {actions}
        {targets.length > 0 ? (
          <>
            <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">Ortak listeye öner</p>
            {/* Like the lists below it, many shared lists scroll inside the menu. */}
            <div className="flex max-h-60 flex-col gap-1 overflow-y-auto">
              {targets.map((target) => (
                <Link
                  key={target.id}
                  href={`/challenges/${target.id}?add=1&media=${item.media.id}&mode=suggest`}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
                >
                  <Send className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block truncate">{target.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{target.groupName}</span>
                  </span>
                </Link>
              ))}
            </div>
            <hr className="my-1" />
          </>
        ) : null}
        <ListTargets
          item={{ mediaItemId: item.media.id, mediaType: item.media.mediaType, title: formatTitle(item.media) }}
          besides={listId}
          heading="Başka listeme ekle"
          // "Ortak listeye öner" above already offers the boxes.
          boxes={false}
        />
        {external.length > 0 || watchable ? <hr className="my-1" /> : null}
        {watchable ? (
          <button type="button" className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted" onClick={() => setWatching(true)}>
            <Tv className="size-3.5 text-muted-foreground" /> Nerede izlenir?
          </button>
        ) : null}
        {external.map((link) => (
          <a
            key={link.href}
            href={link.href}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
          >
            <ExternalLink className="size-3.5 text-muted-foreground" /> {link.label}
          </a>
        ))}
      </Menu>
      {/* Outside the menu: a closed <details> would hide it. */}
      {watchable ? <WatchDialog open={watching} onClose={() => setWatching(false)} mediaItemId={item.media.id} title={formatTitle(item.media)} /> : null}
    </>
  );
}
