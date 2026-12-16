"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/fields";
import { restoreListItemsAction, setRemoveWatchedAction } from "../actions";
import type { RemovedListItem } from "../service";

/**
 * "Günlüğüne eklenen bu listeden çıksın", in the list's settings: saved as soon as it changes. Turning it on
 * asks first about what the list holds that the owner finished already (they go now or stay). It says what it did
 * in place, "Geri al" included: the settings are a dialog, and a notice at the foot of the page would sit behind it.
 */
export function RemoveWatchedSetting({ listId, on }: { listId: string; on: boolean }) {
  const [checked, setChecked] = useState(on);
  const [asking, setAsking] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ removed: RemovedListItem[]; undone: boolean } | null>(null);

  // The box follows the click at once; it goes back if saving fails or the question is turned down.
  function save(next: boolean, existing: "ask" | "remove" | "keep") {
    const before = checked && asking === null;
    setError(null);
    setDone(null);
    setChecked(next);
    startTransition(async () => {
      const result = await setRemoveWatchedAction(listId, next, existing);
      if ("error" in result) {
        setError(result.error);
        setChecked(before);
        return;
      }
      if ("count" in result) {
        setAsking(result.count);
        return;
      }
      setAsking(null);
      if (next) setDone({ removed: result.removed, undone: false });
    });
  }

  function undo(removed: RemovedListItem[]) {
    setError(null);
    startTransition(async () => {
      const undone = await restoreListItemsAction(removed);
      if (undone?.error) setError(undone.error);
      else setDone({ removed, undone: true });
    });
  }

  function cancel() {
    setAsking(null);
    setChecked(false);
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-start gap-2 text-sm">
        <Checkbox
          checked={checked}
          disabled={pending || asking !== null}
          onChange={(event) => save(event.currentTarget.checked, "ask")}
          className="mt-0.5"
        />
        <span>
          Günlüğüne eklenen bu listeden çıksın
          <span className="block text-xs text-muted-foreground">
            Bir ögeyi bitirdiğinde (İzledim, günlük, ortak liste, içe aktarma ya da bağlantılar) öge bu listeden kendiliğinden çıkar. Listeye
            girmeden önceki izlemeler saymaz.
          </span>
        </span>
      </label>
      {asking !== null ? (
        <div role="group" aria-label="Bitirdiğin ögeler" className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <p>{`Listede zaten bitirdiğin ${asking} öge var. Onları da şimdi çıkarayım mı?`}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={pending} onClick={() => save(true, "remove")}>
              Evet, çıkar
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => save(true, "keep")}>
              Hayır, kalsınlar
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={cancel}>
              Vazgeç
            </Button>
          </div>
        </div>
      ) : null}
      {done ? (
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {done.undone
            ? `${done.removed.length} öge listeye geri döndü. Bundan sonra bitirdiklerin yine kendiliğinden çıkar.`
            : done.removed.length === 0
              ? "Bundan sonra bitirdiklerin bu listeden kendiliğinden çıkar."
              : `${done.removed.length} öge listeden çıktı. Bundan sonra bitirdiklerin de kendiliğinden çıkar.`}
          {!done.undone && done.removed.length > 0 ? (
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => undo(done.removed)}>
              Geri al
            </Button>
          ) : null}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
