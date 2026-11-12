"use client";

import { Check, ListPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Menu } from "@/components/menu";
import { buttonVariants } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import { addToMyListAction, removeListItemAction } from "../actions";
import { addedToListNotice, noTargetsNote, type ListTarget } from "../domain";

/** The item to add: its catalog id and type, and its name for the notice. */
export type ItemToAdd = { mediaItemId: string; mediaType: string; title: string };

type Targets = { lists: ListTarget[]; archived: number };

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
 * list's cards, on someone else's list, and with its words (`button`) on an item's page.
 */
export function AddToListMenu({ item, button = false, className }: { item: ItemToAdd; button?: boolean; className?: string }) {
  return (
    <Menu
      className={cn("shrink-0", className)}
      trigger={
        button ? (
          <>
            <ListPlus /> Listeme ekle
          </>
        ) : (
          <ListPlus className="size-4" />
        )
      }
      label={button ? undefined : `“${item.title}” ögesini listeme ekle`}
      title={button ? undefined : "Listeme ekle"}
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
 * Loaded when the menu opens, and ahead of that on a hover or a focus, so every opening is fresh.
 * `besides`: the list the menu belongs to, left out.
 */
export function ListTargets({ item, besides, heading = "Listeme ekle" }: { item: ItemToAdd; besides?: string; heading?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [targets, setTargets] = useState<Targets | "failed" | null>(null);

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

  const shown = targets && targets !== "failed" ? targets.lists.filter((list) => list.id !== besides) : [];
  return (
    <div ref={ref} className="flex flex-col gap-0.5">
      <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">{heading}</p>
      {targets === null ? (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">Listelerin yükleniyor…</p>
      ) : targets === "failed" ? (
        <p className="px-2 py-1.5 text-xs text-destructive">Listelerin yüklenemedi.</p>
      ) : shown.length === 0 ? (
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
    </div>
  );
}

function EmptyNote({ archived, besides }: { archived: number; besides: boolean }) {
  const note = noTargetsNote(archived, besides);
  return (
    <p className="px-2 py-1.5 text-xs text-muted-foreground">
      {note.text}{" "}
      <Link href="/lists" className="font-medium text-foreground underline-offset-4 hover:underline">
        {note.link}
      </Link>
    </p>
  );
}
