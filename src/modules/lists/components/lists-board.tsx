"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDownUp, GripVertical } from "lucide-react";
import { useId, useOptimistic, useState, useTransition } from "react";
import { ShowMore } from "@/components/fold";
import { isFiltering, matchesFilter, useItemFilter } from "@/components/item-filter";
import { NativeSelect } from "@/components/ui/fields";
import { toast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import { reorderListsAction, setListsOrderAction } from "../actions";
import { LISTS_ORDER_LABEL, LISTS_ORDERS, type ListsOrder } from "../domain";
import type { ListSummary } from "../queries";
import { ListCard } from "./list-card";

/** How many lists show at first when they are not ordered by hand. */
const FIRST = 12;
const GRID = "grid grid-cols-1 gap-3 md:grid-cols-2";

/**
 * The lists outside the archive, in the person's order. Ordered by hand, each has a handle: drag it (or
 * focus it and use the arrow keys) and the new order is saved at once. Every list shows then, since
 * dragging moves one among all; a search or a type filter pauses dragging.
 */
export function ListsBoard({ lists, order }: { lists: ListSummary[]; order: ListsOrder }) {
  const manual = order === "manual";
  const filter = useItemFilter();
  const filtering = isFiltering(filter);
  const dndId = useId();
  const serverOrder = lists.map((list) => list.id);
  const [ids, setIds] = useState(serverOrder);
  const [syncedWith, setSyncedWith] = useState(serverOrder.join());
  const [, startTransition] = useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Lists were added, removed or reordered on the server: start again from its order.
  if (serverOrder.join() !== syncedWith) {
    setSyncedWith(serverOrder.join());
    setIds(serverOrder);
  }

  if (!manual) {
    return (
      <ShowMore initial={FIRST} items={lists.map((list) => list.filterKey)} className={GRID}>
        {lists.map((list) => (
          <ListCard key={list.id} list={list} />
        ))}
      </ShowMore>
    );
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const previous = ids;
    const next = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    setIds(next);
    startTransition(async () => {
      const result = await reorderListsAction(next);
      if (result?.error) {
        setIds(previous);
        toast(result.error, { isError: true });
      }
    });
  }

  const byId = new Map(lists.map((list) => [list.id, list]));
  const shown = ids.flatMap((id) => {
    const list = byId.get(id);
    return list && matchesFilter(filter, list.filterKey) ? [list] : [];
  });
  return (
    <>
      {filtering ? <p className="mb-2 text-xs text-muted-foreground">Arama ya da filtre açıkken sürükleyerek sıralanmaz.</p> : null}
      <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={rectSortingStrategy}>
          <div className={GRID}>
            {shown.map((list) => (
              <SortableList key={list.id} list={list} draggable={!filtering} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </>
  );
}

function SortableList({ list, draggable }: { list: ListSummary; draggable: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: list.id,
    disabled: !draggable,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex min-w-0 items-stretch gap-1", isDragging && "relative z-10 [&>a]:shadow-lg [&>a]:ring-2 [&>a]:ring-primary/40")}
    >
      {draggable ? (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`“${list.title}” listesinin yerini değiştir`}
          className="flex w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </button>
      ) : null}
      <div className="min-w-0 flex-1 [&>a]:h-full">
        <ListCard list={list} />
      </div>
    </div>
  );
}

/** "Sırala" for "Listelerim": saved for the person; the "Listeme ekle" menu follows it too. */
export function ListsOrderSelect({ value }: { value: ListsOrder }) {
  const [shown, setShown] = useOptimistic(value);
  const [pending, startTransition] = useTransition();

  function change(order: ListsOrder) {
    startTransition(async () => {
      setShown(order);
      const result = await setListsOrderAction(order);
      if (result?.error) toast(result.error, { isError: true });
    });
  }

  return (
    <label className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <ArrowDownUp className="size-4 shrink-0" aria-hidden />
      <NativeSelect
        value={shown}
        onChange={(event) => change(event.target.value as ListsOrder)}
        disabled={pending}
        aria-label="Listeleri sırala"
        className="h-8 w-auto min-w-0 py-0 pr-8 text-sm"
      >
        {LISTS_ORDERS.map((key) => (
          <option key={key} value={key}>
            {LISTS_ORDER_LABEL[key]}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}
