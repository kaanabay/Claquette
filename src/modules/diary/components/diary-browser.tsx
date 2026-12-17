"use client";

// The diary's rows as the person browses them: the page's search and type chips, then filters by day
// (year, month), rating and person, and an order that chains ("Puan: yüksekten düşüğe, sonra Ad"). Ordered by
// day the rows fold month by month; in any other order they run in one list. Rows come rendered from the
// server (`node`); here they are only picked and put in order.

import { ArrowDownUp, Plus, X } from "lucide-react";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Fold, ShowMore } from "@/components/fold";
import {
  FilterEmpty,
  isFiltering,
  ItemFilterBar,
  matchesFilter,
  NO_FACETS,
  useFilterControls,
  type Facets,
  type ItemFilter,
  type TypeCount,
} from "@/components/item-filter";
import { Input, NativeSelect } from "@/components/ui/fields";
import { useFieldId } from "@/components/ui/use-field-id";
import type { FilterKey } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import {
  changeLevel,
  DEFAULT_SORT,
  isDefaultSort,
  monthCounts,
  nextLevel,
  peopleCounts,
  personLabel,
  ratingCounts,
  sortChoices,
  sortRows,
  yearCounts,
  type SortDir,
  type SortKey,
  type SortLevel,
  type SortValues,
} from "../browse";
import { groupByMonth } from "../domain";
import { monthName } from "../year";

/** A diary row as the browser gets it: rendered on the server (`node`, its `<li>`), with what filters and orders it. */
export type BrowseRow = { key: string; filterKey: FilterKey; sort: SortValues; creators: readonly string[]; node: ReactNode };

/** In one list (any order but the day's), how many show before "Daha fazla göster". */
const FLAT_FIRST = 30;

// A select as wide as its longest choice, yet shrinking on a phone (a long order's name is cut, not the page widened).
const pill = (active: boolean) => cn("h-8 w-auto min-w-0 max-w-full rounded-full text-sm", active && "border-primary bg-accent font-medium");

export function DiaryBrowser({
  rows,
  types,
  creatorLabels,
}: {
  rows: readonly BrowseRow[];
  types: readonly TypeCount[];
  /** Each media type's word for its people ("Yönetmen", "Yazar"). */
  creatorLabels: Readonly<Record<string, string>>;
}) {
  const controls = useFilterControls();
  const filter = controls?.filter ?? null;
  const [levels, setLevels] = useState<SortLevel[]>(() => [...DEFAULT_SORT]);
  const keys = useMemo(() => rows.map((row) => row.filterKey), [rows]);
  const shown = useMemo(() => sortRows(rows.filter((row) => matchesFilter(filter, row.filterKey)), levels), [rows, filter, levels]);
  const byMonth = levels[0]?.key === "day";

  return (
    <>
      <ItemFilterBar items={keys} types={types} searchLabel="Günlüğünde ara" className="mb-4">
        {rows.length >= 2 ? <DiaryControls rows={rows} types={types} creatorLabels={creatorLabels} levels={levels} setLevels={setLevels} /> : null}
      </ItemFilterBar>
      {byMonth ? (
        <Months rows={shown} />
      ) : (
        <ShowMore initial={FLAT_FIRST} items={shown.map((row) => row.filterKey)} as="ul" className="flex flex-col gap-3">
          {shown.map((row) => (
            <Fragment key={row.key}>{row.node}</Fragment>
          ))}
        </ShowMore>
      )}
      <FilterEmpty items={keys} />
    </>
  );
}

/** Rows ordered by day, month by month: the first month open, a search or filter opens every one holding a match. */
function Months({ rows }: { rows: readonly BrowseRow[] }) {
  const groups = groupByMonth(rows.map((row) => ({ day: row.sort.day, row })));
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group, index) => (
        <Fold
          key={group.month}
          level={3}
          defaultOpen={index === 0}
          items={group.rows.map(({ row }) => row.filterKey)}
          title={
            <>
              {group.label} <span className="font-normal text-muted-foreground">({group.rows.length})</span>
            </>
          }
        >
          <ul className="flex flex-col gap-3">
            {group.rows.map(({ row }) => (
              <Fragment key={row.key}>{row.node}</Fragment>
            ))}
          </ul>
        </Fold>
      ))}
    </div>
  );
}

const levelValue = (level: SortLevel) => `${level.key}:${level.dir}`;
const parseLevel = (value: string): SortLevel => {
  const [key, dir] = value.split(":");
  return { key: key as SortKey, dir: dir as SortDir };
};

function DiaryControls({
  rows,
  types,
  creatorLabels,
  levels,
  setLevels,
}: {
  rows: readonly BrowseRow[];
  types: readonly TypeCount[];
  creatorLabels: Readonly<Record<string, string>>;
  levels: readonly SortLevel[];
  setLevels: (levels: SortLevel[]) => void;
}) {
  const fid = useFieldId();
  const controls = useFilterControls();
  if (!controls) return null;
  const { filter, facets, setFacets, setType, setQuery } = controls;
  const set = (patch: Partial<Facets>) => setFacets({ ...facets, ...patch });

  // Each filter's choices count what the other filters leave.
  const leaving = (without: Partial<ItemFilter>) => rows.filter((row) => matchesFilter({ ...filter, ...without }, row.filterKey));
  const forDays = leaving({ day: null }).map((row) => row.filterKey);
  const { years, undated } = yearCounts(forDays);
  const year = facets.day && facets.day !== "undated" ? facets.day.year : null;
  const months = year ? monthCounts(forDays, year) : [];
  const ratings = ratingCounts(leaving({ rating: null }).map((row) => row.filterKey));
  const people = peopleCounts(leaving({ person: [] }));
  const label = personLabel(types, creatorLabels, filter.type);
  const choices = sortChoices(label);
  const next = nextLevel(levels);
  const changed = isFiltering(filter) || !isDefaultSort(levels);

  const dayValue = facets.day === null ? "" : facets.day === "undated" ? "undated" : facets.day.year;
  const monthValue = facets.day && facets.day !== "undated" ? (facets.day.month ?? "") : "";
  const ratingValue = facets.rating === null ? "" : String(facets.rating);

  function reset() {
    setType(null);
    setQuery("");
    setFacets(NO_FACETS);
    setLevels([...DEFAULT_SORT]);
  }

  return (
    <>
      <div role="group" aria-label="Tarihe, puana ve kişiye göre süz" className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label="Yıl"
          value={dayValue}
          onChange={(event) => {
            const value = event.target.value;
            set({ day: value === "" ? null : value === "undated" ? "undated" : { year: value, month: null } });
          }}
          className={pill(dayValue !== "")}
        >
          <option value="">Tüm yıllar</option>
          {years.map((choice) => (
            <option key={choice.year} value={choice.year}>{`${choice.year} (${choice.count})`}</option>
          ))}
          {year && !years.some((choice) => choice.year === year) ? <option value={year}>{`${year} (0)`}</option> : null}
          {undated > 0 || dayValue === "undated" ? <option value="undated">{`Tarihsiz (${undated})`}</option> : null}
        </NativeSelect>
        {year ? (
          <NativeSelect
            aria-label="Ay"
            value={monthValue}
            onChange={(event) => set({ day: { year, month: event.target.value || null } })}
            className={pill(monthValue !== "")}
          >
            <option value="">Bütün yıl</option>
            {months.map((choice) => (
              <option key={choice.month} value={choice.month}>{`${monthName(Number(choice.month) - 1)} (${choice.count})`}</option>
            ))}
            {monthValue && !months.some((choice) => choice.month === monthValue) ? (
              <option value={monthValue}>{`${monthName(Number(monthValue) - 1)} (0)`}</option>
            ) : null}
          </NativeSelect>
        ) : null}
        <NativeSelect
          aria-label="Puan"
          value={ratingValue}
          onChange={(event) => {
            const value = event.target.value;
            set({ rating: value === "" ? null : value === "rated" || value === "unrated" ? value : Number(value) });
          }}
          className={pill(ratingValue !== "")}
        >
          <option value="">Tüm puanlar</option>
          <option value="rated">{`Puanlı (${ratings.rated})`}</option>
          {ratings.ratings.map((choice) => (
            <option key={choice.rating} value={String(choice.rating)}>{`${choice.rating}/10 (${choice.count})`}</option>
          ))}
          {typeof facets.rating === "number" && !ratings.ratings.some((choice) => choice.rating === facets.rating) ? (
            <option value={ratingValue}>{`${facets.rating}/10 (0)`}</option>
          ) : null}
          <option value="unrated">{`Puansız (${ratings.unrated})`}</option>
        </NativeSelect>
        <div className="relative w-full sm:w-56">
          <Input
            type="text"
            list={fid("people")}
            value={facets.person}
            onChange={(event) => set({ person: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Escape") set({ person: "" });
            }}
            placeholder={label}
            aria-label={label}
            autoComplete="off"
            className={cn("h-8 rounded-full pr-8", facets.person && "border-primary")}
          />
          <datalist id={fid("people")}>
            {people.map((person) => (
              <option key={person.name} value={person.name} />
            ))}
          </datalist>
          {facets.person ? (
            <button
              type="button"
              onClick={() => set({ person: "" })}
              aria-label={`${label} süzgecini temizle`}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>
      <div role="group" aria-label="Sıralama" className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <ArrowDownUp className="size-4" aria-hidden /> Sırala
        </span>
        {levels.map((level, index) => (
          <span key={index} className="flex min-w-0 max-w-full items-center gap-1.5">
            {index > 0 ? <span className="text-sm text-muted-foreground">sonra</span> : null}
            <NativeSelect
              aria-label={index === 0 ? "Sıralama" : `${index + 1}. sıralama`}
              value={levelValue(level)}
              onChange={(event) => setLevels(changeLevel(levels, index, parseLevel(event.target.value)))}
              className={pill(index > 0 || !isDefaultSort(levels))}
            >
              {choices.map((choice) => (
                <option key={levelValue(choice)} value={levelValue(choice)}>
                  {choice.label}
                </option>
              ))}
            </NativeSelect>
            {index > 0 ? (
              <button
                type="button"
                onClick={() => setLevels(levels.filter((_, at) => at !== index))}
                aria-label={`${index + 1}. sıralamayı kaldır`}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </span>
        ))}
        {next ? (
          <button
            type="button"
            onClick={() => setLevels([...levels, next])}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Plus className="size-4" aria-hidden /> Sıralama ekle
          </button>
        ) : null}
        {changed ? (
          <button type="button" onClick={reset} className="h-8 rounded-full px-3 text-sm font-medium text-primary hover:bg-muted">
            Sıfırla
          </button>
        ) : null}
      </div>
      {levels.some((level) => level.key === "day") ? null : <p className="text-xs text-muted-foreground">Eşitlerde tarih: eskiden yeniye.</p>}
    </>
  );
}
