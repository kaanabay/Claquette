"use client";

import { Check, ListCheck, ListPlus, Plus, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Menu } from "@/components/menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/fields";
import { toast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import { addToMyListAction, createListWithItemAction, removeListItemAction, undoNewListAction } from "../actions";
import { addedToListNotice, holdingNote, newListNotice, noTargetsNote, type ListTarget } from "../domain";

/** The item to add: its catalog id and type, and its name for the notice. */
export type ItemToAdd = { mediaItemId: string; mediaType: string; title: string };

/** A box ("Öneri kutusu") the person takes part in: "Öner" opens its form with the item. */
type BoxTarget = { id: string; title: string; groupName: string; mediaTypes: string[] };

type Targets = { lists: ListTarget[]; archived: number; boxes: BoxTarget[] };

async function fetchTargets(mediaItemId: string): Promise<Targets | null> {
  try {
    const response = await fetch(`/api/lists/targets?media=${encodeURIComponent(mediaItemId)}`, { cache: "no-store" });
    return response.ok ? ((await response.json()) as Targets) : null;
  } catch {
    // Offline or a deploy in progress: the menu says so.
    return null;
  }
}

/** A load this recent also answers the menu's opening (a hover or a focus loads ahead of the tap). */
const FRESH_MS = 1500;

const row = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted";

/**
 * "Listeme ekle" in a menu of its own, at the end of its row (the panel opens leftwards): on a shared
 * list's cards, on someone else's list, and with its words (`button`) on an item's page. `holding`: the
 * viewer's lists that have the item already (titles, from the page's query); then the trigger is marked
 * "listende" and says where on hover. The menu itself always asks afresh.
 */
export function AddToListMenu({
  item,
  holding = [],
  button = false,
  className,
}: {
  item: ItemToAdd;
  holding?: readonly string[];
  button?: boolean;
  className?: string;
}) {
  const note = holdingNote(holding);
  const Icon = note ? ListCheck : ListPlus;
  return (
    <Menu
      className={cn("shrink-0", className)}
      trigger={
        button ? (
          <>
            <Icon className={note ? "text-primary" : undefined} /> {note ? "Listende" : "Listeme ekle"}
          </>
        ) : (
          <Icon className={cn("size-4", note && "text-primary")} />
        )
      }
      label={button ? undefined : `“${item.title}” ögesini listeme ekle${note ? ` (${note})` : ""}`}
      title={note ? `${note}. Başka listene de ekleyebilirsin.` : button ? undefined : "Listeme ekle"}
      summaryClassName={
        button
          ? buttonVariants({ variant: "outline", size: "sm" })
          : "flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      }
      panelClassName="mt-1 w-64"
    >
      <ListTargets item={item} />
    </Menu>
  );
}

/**
 * The person's lists outside the archive, inside a `Menu`: a tap puts the item at the end of that list
 * (the notice's "Geri al" takes it off again); a list that holds it already says so and leads to it.
 * "Yeni liste" names a new list that starts with the item. Loaded when the menu opens, and ahead of that
 * on a hover or a focus, so every opening is fresh. `besides`: the list the menu belongs to, left out.
 * The boxes the person takes part in follow ("Öner"), unless the menu offers them itself (`boxes`).
 */
export function ListTargets({
  item,
  besides,
  heading = "Listeme ekle",
  boxes = true,
}: {
  item: ItemToAdd;
  besides?: string;
  heading?: string;
  boxes?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [targets, setTargets] = useState<Targets | "failed" | null>(null);
  // The "Yeni liste" field: shown after a tap on its row (at once when there is no list to offer),
  // folded again when the menu closes.
  const [naming, setNaming] = useState(false);

  useEffect(() => {
    const menu = ref.current?.closest("details");
    if (!menu) return;
    let alive = true;
    let loadedAt = 0;
    const load = () => {
      if (Date.now() - loadedAt < FRESH_MS) return;
      loadedAt = Date.now();
      void fetchTargets(item.mediaItemId).then((result) => {
        if (alive) setTargets(result ?? "failed");
      });
    };
    const ahead = () => {
      if (!menu.open) load();
    };
    const onToggle = () => {
      if (menu.open) load();
      else setNaming(false);
    };
    menu.addEventListener("pointerenter", ahead);
    menu.addEventListener("focusin", ahead);
    menu.addEventListener("toggle", onToggle);
    return () => {
      alive = false;
      menu.removeEventListener("pointerenter", ahead);
      menu.removeEventListener("focusin", ahead);
      menu.removeEventListener("toggle", onToggle);
    };
  }, [item.mediaItemId]);

  /** The list now holds the item (its row), or no longer does (null). */
  function hold(listId: string, itemId: string | null) {
    setTargets((current) =>
      current && current !== "failed"
        ? { ...current, lists: current.lists.map((list) => (list.id === listId ? { ...list, itemId } : list)) }
        : current,
    );
  }

  /** The menu's lists change without a reload: a new list goes first (the newest change), an undone one goes. */
  function changeLists(change: (lists: ListTarget[]) => ListTarget[]) {
    setTargets((current) => (current && current !== "failed" ? { ...current, lists: change(current.lists) } : current));
  }

  async function add(list: ListTarget) {
    const result = await addToMyListAction({ listId: list.id, mediaItemId: item.mediaItemId, mediaType: item.mediaType });
    if ("error" in result) {
      toast(result.error, { isError: true });
      return;
    }
    hold(list.id, result.itemId);
    toast(addedToListNotice(item.title, list.title), {
      action: {
        label: "Geri al",
        onClick: async () => {
          const undone = await removeListItemAction(result.itemId);
          if ("error" in undone) toast(undone.error, { isError: true });
          else hold(list.id, null);
        },
      },
    });
  }

  /** Returns whether the list was made (the field keeps what was typed otherwise). */
  async function create(title: string): Promise<boolean> {
    const result = await createListWithItemAction({ title, mediaItemId: item.mediaItemId, mediaType: item.mediaType });
    if ("error" in result) {
      toast(result.error, { isError: true });
      return false;
    }
    changeLists((lists) => [{ id: result.listId, title: result.title, itemId: result.itemId }, ...lists]);
    setNaming(false);
    const menu = ref.current?.closest("details");
    if (menu) menu.open = false;
    toast(newListNotice(item.title, result.title), {
      action: {
        label: "Geri al",
        onClick: async () => {
          const undone = await undoNewListAction(result.listId, result.itemId);
          if ("error" in undone) toast(undone.error, { isError: true });
          else if (undone.deleted) changeLists((lists) => lists.filter((list) => list.id !== result.listId));
          else hold(result.listId, null);
        },
      },
    });
    return true;
  }

  const shown = targets && targets !== "failed" ? targets.lists.filter((list) => list.id !== besides) : [];
  const boxTargets =
    boxes && targets && targets !== "failed"
      ? (targets.boxes ?? []).filter((box) => box.mediaTypes.length === 0 || box.mediaTypes.includes(item.mediaType))
      : [];
  return (
    <div ref={ref} className="flex flex-col gap-0.5">
      <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">{heading}</p>
      {targets === null ? (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">Listelerin yükleniyor…</p>
      ) : targets === "failed" ? (
        <p className="px-2 py-1.5 text-xs text-destructive">Listelerin yüklenemedi.</p>
      ) : (
        <>
          {shown.length === 0 ? (
            <EmptyNote archived={targets.archived} besides={besides !== undefined} />
          ) : (
            // Many lists scroll inside the menu instead of stretching it down the page.
            <ul className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
              {shown.map((list) => (
                <li key={list.id}>
                  {list.itemId ? (
                    <Link href={`/lists/${list.id}#item-${list.itemId}`} title="Listede göster" className={row}>
                      <Check className="size-3.5 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 truncate">{list.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">Ekli</span>
                    </Link>
                  ) : (
                    <button type="button" onClick={() => void add(list)} className={row}>
                      <ListPlus className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{list.title}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {naming || shown.length === 0 ? (
            <NewListField onCreate={create} autoFocus={naming} />
          ) : (
            // Opens the field inside the menu, so the menu stays open.
            <div data-menu-stay>
              <button type="button" onClick={() => setNaming(true)} className={row}>
                <Plus className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">Yeni liste</span>
              </button>
            </div>
          )}
          {boxTargets.length > 0 ? (
            <>
              <hr className="my-1" />
              <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">Öner</p>
              <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
                {boxTargets.map((box) => (
                  <li key={box.id}>
                    <Link href={`/challenges/${box.id}?add=1&media=${item.mediaItemId}`} className={row}>
                      <Send className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{box.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{box.groupName}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}

function EmptyNote({ archived, besides }: { archived: number; besides: boolean }) {
  const note = noTargetsNote(archived, besides);
  return (
    <p className="px-2 py-1.5 text-xs text-muted-foreground">
      {note.text}
      {note.link ? (
        <>
          {" "}
          <Link href="/lists" className="font-medium text-foreground underline-offset-4 hover:underline">
            {note.link}
          </Link>
        </>
      ) : null}
    </p>
  );
}

/**
 * Names a new list for the item: Enter or "Oluştur" makes it. Not a `<form>`, since the menu may sit
 * inside one; `data-menu-stay` keeps the menu open while it works.
 */
function NewListField({ onCreate, autoFocus }: { onCreate: (title: string) => Promise<boolean>; autoFocus: boolean }) {
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);

  async function submit() {
    const name = title.trim();
    if (!name || pending) return;
    setPending(true);
    const made = await onCreate(name);
    setPending(false);
    if (made) setTitle("");
  }

  return (
    <div data-menu-stay className="flex items-center gap-1.5 px-1 pt-1">
      <Input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          void submit();
        }}
        // Read-only rather than disabled while it works, so the field keeps its focus.
        readOnly={pending}
        maxLength={80}
        placeholder="Yeni listenin adı"
        aria-label="Yeni listenin adı"
        enterKeyHint="done"
        autoFocus={autoFocus}
        className="h-8 min-w-0 flex-1 px-2"
      />
      <Button type="button" size="sm" onClick={() => void submit()} disabled={pending || !title.trim()}>
        Oluştur
      </Button>
    </div>
  );
}
