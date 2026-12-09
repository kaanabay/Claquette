"use client";

import { Check } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Modal } from "@/components/ui/modal";
import { MediaCover } from "@/modules/media/components/media-cover";
import { formatTitle, type Titled } from "@/modules/media/titles";

type PosterItem = { id: string; media: Titled & { year: number | null; imageUrl: string | null }; type: { icon: string } };

/**
 * A list as a grid of covers ("Afişler"): three across on a phone, up to six where there is room. Pointing
 * at a cover (or focusing it) shows its name and year; a press opens the item in a dialog (`detail`) with
 * what a row offers. Items with no cover show their name all the time.
 */
export function PosterGrid<T extends PosterItem>({
  items,
  rank,
  finished,
  detail,
}: {
  /** What to show, already searched and filtered. */
  items: readonly T[];
  rank?: (item: T) => number | null;
  /** The owner's "İzledim" mark, as a tick on the cover. */
  finished?: (item: T) => boolean;
  detail: (item: T, headingId: string) => ReactNode;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const headingId = useId();
  // Gone from the list (removed in the dialog, say): the dialog closes with it.
  const open = items.find((item) => item.id === openId);

  return (
    <>
      <div className="@container">
        <ol className="grid grid-cols-3 gap-2 @md:grid-cols-4 @xl:grid-cols-5 @3xl:grid-cols-6 sm:gap-3">
          {items.map((item) => {
            const title = formatTitle(item.media);
            const number = rank?.(item) ?? null;
            return (
              <li key={item.id} id={`item-${item.id}`} data-highlight-id={item.id} className="min-w-0 scroll-mt-24 rounded-md">
                <button
                  type="button"
                  onClick={() => setOpenId(item.id)}
                  aria-label={[number !== null ? `${number}.` : null, title, item.media.year].filter(Boolean).join(" ")}
                  className="group relative block w-full rounded-md text-left"
                >
                  <MediaCover src={item.media.imageUrl} title={title} icon={item.type.icon} className="w-full" />
                  {number !== null ? (
                    <span className="absolute top-1 left-1 rounded bg-background/90 px-1.5 text-xs font-semibold tabular-nums shadow-xs">{number}</span>
                  ) : null}
                  {finished?.(item) ? (
                    <span className="absolute top-1 right-1 rounded-full bg-primary p-0.5 text-primary-foreground shadow-xs" title="Bitirdin">
                      <Check className="size-3" aria-hidden />
                    </span>
                  ) : null}
                  <span
                    aria-hidden
                    className={
                      "pointer-events-none absolute inset-x-0 bottom-0 flex flex-col rounded-b-md bg-linear-to-t from-black/85 via-black/60 to-transparent p-2 pt-8 text-xs text-white transition-opacity " +
                      (item.media.imageUrl ? "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" : "")
                    }
                  >
                    <span className="line-clamp-3 font-medium leading-snug wrap-anywhere">{title}</span>
                    {item.media.year ? <span className="text-white/80">{item.media.year}</span> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <Modal open={open !== undefined} onClose={() => setOpenId(null)} labelledBy={headingId} className="w-[min(32rem,calc(100vw-2rem))]">
        {open ? detail(open, headingId) : null}
      </Modal>
    </>
  );
}
