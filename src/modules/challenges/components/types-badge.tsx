"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";

/** How many types the badge names before "+N". */
const SHOWN = 3;

/**
 * The content types a shared list takes. Past three it names the first three and counts the rest ("+5"), so the
 * header doesn't widen the page on a phone; hovering shows them all, a tap spells them out (and folds them back).
 */
export function TypesBadge({ labels }: { labels: readonly string[] }) {
  const [open, setOpen] = useState(false);
  if (labels.length === 0) return <Badge>Tüm içerik türleri</Badge>;
  const all = labels.join(", ");
  if (labels.length <= SHOWN) return <Badge>{all}</Badge>;
  return (
    <button
      type="button"
      onClick={() => setOpen((value) => !value)}
      aria-expanded={open}
      aria-label={`İçerik türleri: ${all}`}
      title={all}
      className="max-w-full rounded-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Badge className={open ? "whitespace-normal" : undefined}>
        {open ? (
          all
        ) : (
          <>
            {labels.slice(0, SHOWN).join(", ")} <span className="font-semibold text-foreground">+{labels.length - SHOWN}</span>
          </>
        )}
      </Badge>
    </button>
  );
}
