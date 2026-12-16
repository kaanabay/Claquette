import { RotateCcw, Star } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatShortDate, fromDayValue } from "@/lib/short-date";
import { itemHref } from "@/modules/items/components/item-page-link";
import { AddToListMenu } from "@/modules/lists/components/add-to-list";
import { MediaCover } from "@/modules/media/components/media-cover";
import { MediaTitle } from "@/modules/media/components/media-title";
import { formatTitle } from "@/modules/media/titles";
import type { DiaryRow } from "../queries";
import { monthName, monthShort, type Dated, type YearSummary } from "../year";

/** One number of the year, with what it counts. */
export function StatTile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border bg-card p-4 shadow-xs">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-3xl font-semibold tabular-nums tracking-tight">{value}</span>
      {detail ? <span className="text-xs text-muted-foreground">{detail}</span> : null}
    </div>
  );
}

/** Watches per media type: one bar each, the longest the most. */
export function TypeBars({ types }: { types: YearSummary<DiaryRow>["types"] }) {
  const most = Math.max(...types.map((type) => type.count));
  return (
    <ul className="flex flex-col gap-3">
      {types.map((type) => (
        <li key={type.slug} className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
          <span className="truncate">
            <span aria-hidden>{type.icon}</span> {type.label}
          </span>
          <span className="h-3 rounded-r bg-chart" style={{ width: `${Math.max((type.count / most) * 100, 2)}%` }} aria-hidden />
          <span className="tabular-nums text-muted-foreground">{type.count}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Watches per month as columns from one baseline. The busiest month carries its number; the others show
 * theirs on hover, and the list reads out every month for screen readers.
 */
export function MonthChart({ months, busiest }: { months: readonly number[]; busiest: number | null }) {
  const most = Math.max(...months, 1);
  return (
    <ol className="flex items-end gap-0.5 sm:gap-1.5" aria-label="Aylara göre kayıtlar">
      {months.map((count, index) => (
        <li key={index} className="group flex min-w-0 flex-1 flex-col items-center gap-1" title={`${monthName(index)}: ${count} kayıt`}>
          <span
            className={
              index === busiest
                ? "text-xs font-medium tabular-nums"
                : "text-xs tabular-nums text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
            }
            aria-hidden
          >
            {count}
          </span>
          <span className="flex h-32 w-full items-end justify-center border-b" aria-hidden>
            {count > 0 ? <span className="w-full max-w-6 rounded-t bg-chart" style={{ height: `${(count / most) * 100}%` }} /> : null}
          </span>
          <span className="text-[11px] text-muted-foreground" aria-hidden>
            {monthShort(index)}
          </span>
          <span className="sr-only">{`${monthName(index)}: ${count} kayıt`}</span>
        </li>
      ))}
    </ol>
  );
}

/** An item of the year (best rated, first, last) with what it says about it. */
export function YearItem({ row, holding, children }: { row: Dated<DiaryRow>; holding: readonly string[]; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-xs">
      <MediaCover src={row.media.imageUrl} title={formatTitle(row.media)} icon={row.type.icon} className="w-12" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-medium leading-snug">
          {/* A shared list's finish leads to its item there, a diary row to the item's own page. */}
          <Link href={row.source.kind === "shared" ? `/entries/${row.source.entryId}` : itemHref(row.media.id)} prefetch={false} className="hover:underline">
            <MediaTitle media={row.media} />
          </Link>
        </p>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{formatShortDate(fromDayValue(row.day))}</span>
          {row.rating ? (
            <span className="flex items-center gap-1" title={`${row.rating}/10 puan`}>
              <Star className="size-3 fill-primary text-primary" aria-hidden /> {row.rating}/10
            </span>
          ) : null}
          {row.rewatch ? (
            <span className="flex items-center gap-1">
              <RotateCcw className="size-3" aria-hidden /> Yeniden
            </span>
          ) : null}
          {children}
        </p>
      </div>
      <div className="-mt-1 -mr-1 shrink-0">
        <AddToListMenu item={{ mediaItemId: row.media.id, mediaType: row.media.mediaType, title: formatTitle(row.media) }} holding={holding} />
      </div>
    </div>
  );
}
