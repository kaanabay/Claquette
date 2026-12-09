"use client";

import { LayoutGrid, LayoutList, List } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import type { ActionState } from "@/lib/action-state";
import { cn } from "@/lib/utils";
import { LIST_LAYOUT_LABEL, LIST_LAYOUTS, type ListLayout } from "../domain";

const ICONS: Record<ListLayout, typeof List> = { rows: LayoutList, compact: List, posters: LayoutGrid };

/**
 * "Görünüm": full rows, compact rows or covers. With `save` (signed in) the pick is kept: the owner's for
 * everyone who opens the list, a visitor's for themselves. Signed out, it only changes this view, through
 * `?layout=` in the address.
 */
export function LayoutToggle({ value, save }: { value: ListLayout; save?: (layout: ListLayout) => Promise<ActionState> }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [shown, setShown] = useOptimistic(value);
  const [pending, startTransition] = useTransition();

  function change(layout: ListLayout) {
    if (layout === shown) return;
    startTransition(async () => {
      setShown(layout);
      const params = new URLSearchParams(searchParams);
      if (save) {
        const result = await save(layout);
        if (result?.error) {
          toast(result.error, { isError: true });
          return;
        }
        // Kept: a one-off pick in the address would hide it.
        if (!params.has("layout")) return;
        params.delete("layout");
      } else {
        params.set("layout", layout);
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  return (
    <div role="group" aria-label="Görünüm" className="flex shrink-0 rounded-md border bg-card p-0.5" aria-busy={pending}>
      {LIST_LAYOUTS.map((layout) => {
        const Icon = ICONS[layout];
        return (
          <button
            key={layout}
            type="button"
            aria-pressed={shown === layout}
            aria-label={LIST_LAYOUT_LABEL[layout]}
            title={LIST_LAYOUT_LABEL[layout]}
            onClick={() => change(layout)}
            className={cn(
              "flex size-7 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground",
              shown === layout && "bg-muted text-foreground",
            )}
          >
            <Icon className="size-4" />
          </button>
        );
      })}
    </div>
  );
}
