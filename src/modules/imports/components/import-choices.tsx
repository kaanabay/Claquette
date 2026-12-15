"use client";

import { Checkbox } from "@/components/ui/fields";
import { shortDay } from "../domain";
import type { CatchUpWatch } from "../trakt";

/**
 * Watches Trakt has from catch-up minutes (many things marked at once: their day is when the person caught
 * up, not when they watched). They go undated; the person may keep the day of any of them, day by day or
 * one by one.
 */
export function CatchUpPicker({ items, useDay, onChange }: { items: readonly CatchUpWatch[]; useDay: ReadonlySet<string>; onChange: (next: Set<string>) => void }) {
  if (items.length === 0) return null;
  const days = new Map<string, CatchUpWatch[]>();
  for (const item of items) days.set(item.day ?? "", [...(days.get(item.day ?? "") ?? []), item]);
  const set = (keys: readonly string[], on: boolean) => {
    const next = new Set(useDay);
    for (const key of keys) {
      if (on) next.add(key);
      else next.delete(key);
    }
    onChange(next);
  };
  return (
    <section className="flex flex-col gap-2" aria-label="Toplu işaretlenenler">
      <h4 className="text-sm font-medium">{`Toplu işaretlenenler (${items.length})`}</h4>
      <p className="text-xs text-muted-foreground">
        Bunları Trakt&apos;ta aynı dakikada başka birçok şeyle birlikte işaretlemişsin; günleri izlediğin gün değil, işaretlediğin gün olabilir. Günlüğe
        tarihsiz giderler. Gününü bildiklerini seç: o gün kaydedilir.
      </p>
      <ul className="flex flex-col gap-2">
        {[...days].map(([day, watches]) => {
          const picked = watches.filter((watch) => useDay.has(watch.key)).length;
          return (
            <li key={day} className="rounded-lg border p-2 text-sm">
              <label className="flex items-start gap-2">
                <Checkbox
                  className="mt-0.5"
                  checked={picked === watches.length}
                  ref={(input) => {
                    if (input) input.indeterminate = picked > 0 && picked < watches.length;
                  }}
                  onChange={(event) => set(watches.map((watch) => watch.key), event.target.checked)}
                />
                <span>{`${shortDay(day || null)} gününü kullan (${watches.length})`}</span>
              </label>
              <details className="mt-1 pl-6">
                <summary className="cursor-pointer text-xs text-muted-foreground">Tek tek seç</summary>
                <ul className="mt-1 flex flex-col gap-1">
                  {watches.map((watch) => (
                    <li key={watch.key}>
                      <label className="flex items-start gap-2">
                        <Checkbox className="mt-0.5" checked={useDay.has(watch.key)} onChange={(event) => set([watch.key], event.target.checked)} />
                        <span className="wrap-anywhere">{watch.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export type ConflictPolicy = "source" | "keep";

/**
 * Watches the source and Claquette disagree on: which one wins, for all of them at once or one by one.
 * `flipped` holds the ones picked against the choice for all.
 */
export function ConflictChoice({
  conflicts,
  at,
  policy,
  flipped,
  onPolicy,
  onFlipped,
}: {
  conflicts: readonly { key: string; title: string; lines: string[] }[];
  /** The site with "-daki" (SOURCE_AT). */
  at: string;
  policy: ConflictPolicy;
  flipped: ReadonlySet<string>;
  onPolicy: (policy: ConflictPolicy) => void;
  onFlipped: (next: Set<string>) => void;
}) {
  if (conflicts.length === 0) return null;
  return (
    <fieldset className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <legend className="px-1 font-medium">{`Çakışanlar (${conflicts.length})`}</legend>
      <p className="text-xs text-muted-foreground">{`Bu kayıtlar Claquette'te de var, ama ${at}nden farklı bir günü, puanı ya da notu var. Hangisi geçerli olsun?`}</p>
      {(["source", "keep"] as const).map((value) => (
        <label key={value} className="flex items-center gap-2">
          <input
            type="radio"
            name="conflict-policy"
            className="size-4 accent-primary"
            checked={policy === value}
            onChange={() => {
              onPolicy(value);
              onFlipped(new Set());
            }}
          />
          {value === "source" ? `${at}ler` : "Claquette'tekiler"}
        </label>
      ))}
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">Tek tek seç</summary>
        <p className="mt-1 text-xs text-muted-foreground">{`Önce Claquette'teki, sonra ${at} değer. İşaretliyse ${at} geçerli olur.`}</p>
        <ul className="mt-2 flex flex-col gap-1">
          {conflicts.map((conflict) => {
            const takesSource = (policy === "source") !== flipped.has(conflict.key);
            return (
              <li key={conflict.key}>
                <label className="flex items-start gap-2">
                  <Checkbox
                    className="mt-0.5"
                    checked={takesSource}
                    onChange={() => {
                      const next = new Set(flipped);
                      if (next.has(conflict.key)) next.delete(conflict.key);
                      else next.add(conflict.key);
                      onFlipped(next);
                    }}
                  />
                  <span className="wrap-anywhere">
                    <span className="font-medium">{conflict.title}</span>: <span className="text-muted-foreground">{conflict.lines.join(", ")}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </details>
    </fieldset>
  );
}
