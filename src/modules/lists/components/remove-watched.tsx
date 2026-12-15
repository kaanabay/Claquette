"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/fields";
import { toast } from "@/components/ui/toaster";
import { restoreListItemsAction, setRemoveWatchedAction } from "../actions";
import type { RemovedListItem } from "../service";

/**
 * "Günlüğüne eklenen bu listeden çıksın", in the list's settings: saved as soon as it changes. Turning it on
 * asks first about what the list holds that the owner finished already (they go now or stay).
 */
export function RemoveWatchedSetting({ listId, on }: { listId: string; on: boolean }) {
  const [checked, setChecked] = useState(on);
  const [asking, setAsking] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // The box follows the click at once; it goes back if saving fails or the question is turned down.
  function save(next: boolean, existing: "ask" | "remove" | "keep") {
    const before = checked && asking === null;
    setError(null);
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
      if (next) announce(result.removed);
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
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function announce(removed: RemovedListItem[]) {
  if (removed.length === 0) {
    toast("Bundan sonra bitirdiklerin bu listeden kendiliğinden çıkar.");
    return;
  }
  toast(`${removed.length} öge listeden çıktı. Bundan sonra bitirdiklerin de kendiliğinden çıkar.`, {
    action: {
      label: "Geri al",
      onClick: async () => {
        const undone = await restoreListItemsAction(removed);
        if (undone?.error) toast(undone.error, { isError: true });
      },
    },
  });
}
