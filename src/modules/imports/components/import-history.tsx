"use client";

import { useId, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toaster";
import { formatShortDate } from "@/lib/short-date";
import { undoImportAction } from "../actions";
import { SOURCE_LABEL } from "../domain";
import type { ImportRun } from "../queries";

const STATUS = { running: "Yarım kaldı", done: "Bitti", undone: "Geri alındı" } as const;

const what = (run: ImportRun) =>
  [`${run.added} kayıt eklendi`, run.updated > 0 ? `${run.updated} güncellendi` : null, run.listItems > 0 ? `${run.listItems} liste ögesi` : null].filter(Boolean).join(", ");

/** The person's imports, each with "Geri al" until it is undone. */
export function ImportHistory({ runs }: { runs: ImportRun[] }) {
  const [asking, setAsking] = useState<ImportRun | null>(null);
  const [pending, startTransition] = useTransition();
  const headingId = useId();

  const undo = (run: ImportRun) =>
    startTransition(async () => {
      const response = await undoImportAction(run.id);
      setAsking(null);
      toast("error" in response ? response.error : response.notice, { isError: "error" in response });
    });

  if (runs.length === 0) return <p className="text-sm text-muted-foreground">Henüz bir aktarım yok.</p>;
  return (
    <>
      <ul className="flex flex-col gap-3">
        {runs.map((run) => (
          <li key={run.id} className="flex flex-col gap-1 rounded-lg border p-3 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{SOURCE_LABEL[run.source]}</span>
              <span className="text-muted-foreground">{formatShortDate(run.createdAt)}</span>
              <Badge tone={run.status === "done" ? "emerald" : run.status === "running" ? "amber" : undefined}>{STATUS[run.status]}</Badge>
            </p>
            <p className="text-muted-foreground">{what(run)}</p>
            {run.status === "running" ? <p className="text-xs text-muted-foreground">Aynı dosyayı yeniden yüklersen kaldığı yerden sürer.</p> : null}
            {run.status !== "undone" ? (
              <div>
                <Button size="sm" variant="outline" onClick={() => setAsking(run)}>
                  Geri al
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <Modal open={asking !== null} onClose={() => setAsking(null)} labelledBy={headingId}>
        {asking ? (
          <div className="flex flex-col gap-4">
            <h2 id={headingId} className="text-lg font-semibold">
              Aktarım geri alınsın mı?
            </h2>
            <p className="text-sm text-muted-foreground">
              {`${SOURCE_LABEL[asking.source]} aktarımının eklediği kayıtlar ve açtığı listeler silinir, değiştirdiği kayıtlar eski hâline döner. Sonradan bu kayıtlarda yaptığın değişiklikler de gider.`}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setAsking(null)} disabled={pending}>
                Vazgeç
              </Button>
              <Button variant="destructive" onClick={() => undo(asking)} disabled={pending}>
                Geri al
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
