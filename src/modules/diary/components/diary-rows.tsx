import { Lock, RotateCcw, Star } from "lucide-react";
import Link from "next/link";
import { Fold, ShowMore } from "@/components/fold";
import { FilteredCount, FilterItem } from "@/components/item-filter";
import { formatShortDate, fromDayValue } from "@/lib/short-date";
import { itemHref } from "@/modules/items/components/item-page-link";
import { AddToListMenu } from "@/modules/lists/components/add-to-list";
import { MediaCover } from "@/modules/media/components/media-cover";
import { MediaTitle } from "@/modules/media/components/media-title";
import { formatTitle } from "@/modules/media/titles";
import { groupByMonth, UNDATED_LABEL } from "../domain";
import type { DiaryRow } from "../queries";
import { DiaryRowMenu } from "./diary-row-menu";

type Holding = Readonly<Record<string, readonly string[]>>;

/**
 * The diary month by month: the latest month open, earlier ones folded (a search opens them), each counting
 * what the page's filter leaves. The owner
 * (`editable`) changes or deletes their own rows; a shared list's finish is changed on its item's page.
 */
export function DiaryMonths({ rows, editable, holding }: { rows: DiaryRow[]; editable: boolean; holding: Holding }) {
  return (
    <div className="flex flex-col gap-6">
      {groupByMonth(rows).map((group, index) => (
        <Fold
          key={group.month}
          level={3}
          defaultOpen={index === 0}
          items={group.rows.map((row) => row.filterKey)}
          title={
            <>
              {group.label}{" "}
              <span className="font-normal text-muted-foreground">
                (<FilteredCount items={group.rows.map((row) => row.filterKey)} />)
              </span>
            </>
          }
        >
          <ul className="flex flex-col gap-3">
            {group.rows.map((row) => (
              <FilterItem key={row.key} filterKey={row.filterKey}>
                <DiaryRowItem row={row} editable={editable} holding={holding[row.media.id] ?? []} />
              </FilterItem>
            ))}
          </ul>
        </Fold>
      ))}
    </div>
  );
}

/** The latest rows in one run (a profile), the first five showing. */
/** Rows one under another, the first five and "Daha fazla göster". `bare`: rows of one item on its page (no cover or name). */
export function DiaryLog({ rows, editable, holding, bare = false }: { rows: DiaryRow[]; editable: boolean; holding: Holding; bare?: boolean }) {
  return (
    <ShowMore initial={5} items={rows.map((row) => row.filterKey)} as="ul" className="flex flex-col gap-3">
      {rows.map((row) => (
        <DiaryRowItem key={row.key} row={row} editable={editable} holding={holding[row.media.id] ?? []} bare={bare} />
      ))}
    </ShowMore>
  );
}

function DiaryRowItem({ row, editable, holding, bare = false }: { row: DiaryRow; editable: boolean; holding: readonly string[]; bare?: boolean }) {
  const meta = [row.type.label, row.media.year, row.media.creators.slice(0, 2).join(", ")].filter(Boolean).join(" · ");
  const source = row.source;
  return (
    <li
      data-highlight-id={source.kind === "diary" ? source.id : source.entryId}
      className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-xs"
    >
      {bare ? null : <MediaCover src={row.media.imageUrl} title={formatTitle(row.media)} icon={row.type.icon} className="w-12" />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {bare ? null : (
          <>
            <p className="font-medium leading-snug">
              {/* A shared list's finish leads to its item there, a diary row to the item's own page. */}
              <Link href={source.kind === "shared" ? `/entries/${source.entryId}` : itemHref(row.media.id)} prefetch={false} className="hover:underline">
                <MediaTitle media={row.media} />
              </Link>
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {row.type.icon} {meta}
            </p>
          </>
        )}
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{row.day ? formatShortDate(fromDayValue(row.day)) : UNDATED_LABEL}</span>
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
          {source.kind === "shared" ? (
            <Link href={`/entries/${source.entryId}`} className="hover:underline">
              {source.title}
            </Link>
          ) : (
            <>
              {source.listId ? (
                <Link href={`/lists/${source.listId}`} className="hover:underline">
                  {source.listTitle}
                </Link>
              ) : null}
              {/* The same watch, finished in a shared list too. */}
              {source.shared.map((finish) => (
                <Link key={finish.entryId} href={`/entries/${finish.entryId}`} className="hover:underline">
                  {finish.title}
                </Link>
              ))}
            </>
          )}
          {editable && source.kind === "diary" && !source.visibleToOthers ? (
            <span className="flex items-center gap-1" title="Bu kaydı yalnız sen görürsün">
              <Lock className="size-3" aria-hidden /> Yalnız sen
            </span>
          ) : null}
        </p>
        {row.note ? <DiaryNote note={row.note} /> : null}
      </div>
      <div className="-mt-1 -mr-1 flex shrink-0 items-center gap-1">
        {bare ? null : (
          <AddToListMenu item={{ mediaItemId: row.media.id, mediaType: row.media.mediaType, title: formatTitle(row.media) }} holding={holding} />
        )}
        {editable && source.kind === "diary" ? (
          <DiaryRowMenu
            entry={{
              id: source.id,
              title: formatTitle(row.media),
              day: row.day,
              rating: row.rating,
              rewatch: row.rewatch,
              note: row.note,
              isPrivate: source.isPrivate,
              listTitle: source.listId ? source.listTitle : null,
            }}
          />
        ) : null}
      </div>
    </li>
  );
}

/** How much of a long note (an imported review) shows before "Devamı". */
const NOTE_PREVIEW = 280;

/** A row's note; a long one shows its start and opens in place. */
function DiaryNote({ note }: { note: string }) {
  const className = "whitespace-pre-wrap text-sm italic text-muted-foreground";
  if (note.length <= NOTE_PREVIEW + 40) return <p className={className}>“{note}”</p>;
  return (
    <details className={`group ${className}`}>
      <summary className="cursor-pointer list-none">
        <span className="group-open:hidden">
          “{note.slice(0, NOTE_PREVIEW).trimEnd()}…” <span className="not-italic font-medium text-primary">Devamı</span>
        </span>
        <span className="hidden not-italic font-medium text-primary group-open:inline">Kısalt</span>
      </summary>
      <p className="mt-1">“{note}”</p>
    </details>
  );
}
