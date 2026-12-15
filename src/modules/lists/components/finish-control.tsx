"use client";

import { Check, Circle } from "lucide-react";
import Link from "next/link";
import { useId, useState, useTransition, type FormEvent } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox, Input, Label } from "@/components/ui/fields";
import { highlight } from "@/components/ui/highlight";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toaster";
import { useFieldId } from "@/components/ui/use-field-id";
import { formatShortDate, toDayValue } from "@/lib/short-date";
import { cn } from "@/lib/utils";
import { progressLabel } from "@/modules/entries/labels";
import { MediaTitle } from "@/modules/media/components/media-title";
import { finishListItemAction, undoFinishAction, unfinishAction } from "../actions";
import { finishDefaults } from "../finishes";
import type { ListPageData } from "../queries";
import type { FinishUndo } from "../service";

type Item = ListPageData["items"][number];

/**
 * How the list treats a finished item: what the dialog remembered last time there, or (`automatic`) the
 * list takes what its owner finishes off by itself ("Günlüğüne eklenen bu listeden çıksın").
 */
export type FinishSetting = { remembered: boolean | null; automatic: boolean };

const pill = "h-7 w-fit max-w-full px-2.5";

/**
 * "İzledim" on the owner's row. It opens a dialog that asks the day and whether the item leaves the
 * list; the list may remember that choice, but nothing happens before "Kaydet". The mark is a row of the
 * person's diary. A marked item shows its latest day and opens the same dialog to change that day, log it
 * again (a rewatch: another diary row) or take the mark off. One finished in a shared list links there
 * (its progress is kept in that list). `compact`: the button is only an icon (compact rows).
 */
export function FinishControl({ item, setting, compact = false }: { item: Item; setting: FinishSetting; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const label = progressLabel("completed", item.media.mediaType);
  const finish = item.finish;

  if (finish && !finish.marked && finish.entryId) {
    const text = `${label} · ${finish.challengeTitle}`;
    return (
      <Link
        href={`/entries/${finish.entryId}`}
        title={`“${finish.challengeTitle}” listesinde bitirdin`}
        aria-label={compact ? text : undefined}
        className={cn(buttonVariants({ size: compact ? "icon" : "sm" }), compact ? "size-8 shrink-0" : pill)}
      >
        <Check /> {compact ? null : <span className="min-w-0 truncate">{text}</span>}
      </Link>
    );
  }
  const text = finish?.finishedAt ? `${label} · ${formatShortDate(finish.finishedAt)}` : label;
  return (
    <>
      <Button
        type="button"
        size={compact ? "icon" : "sm"}
        variant={finish ? "default" : "outline"}
        aria-pressed={finish !== null}
        onClick={() => setOpen(true)}
        title={compact ? text : finish ? "Günü değiştir ya da işareti kaldır" : undefined}
        aria-label={compact ? label : undefined}
        className={compact ? "size-8 shrink-0" : pill}
      >
        {finish ? <Check /> : <Circle />} {compact ? null : text}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} labelledBy={headingId}>
        <FinishForm item={item} label={label} setting={setting} headingId={headingId} close={() => setOpen(false)} />
      </Modal>
    </>
  );
}

function FinishForm({
  item,
  label,
  setting,
  headingId,
  close,
}: {
  item: Item;
  label: string;
  setting: FinishSetting;
  headingId: string;
  close: () => void;
}) {
  const fid = useFieldId();
  const defaults = finishDefaults(setting.remembered);
  const marked = item.finish?.marked === true;
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function offerUndo(message: string, undo: FinishUndo) {
    toast(message, {
      action: {
        label: "Geri al",
        onClick: async () => {
          const undone = await undoFinishAction(undo);
          if (undone?.error) toast(undone.error, { isError: true });
          else if (undo.removed) highlight([undo.removed.id]);
        },
      },
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const choice = {
      itemId: item.id,
      day: String(data.get("day") ?? ""),
      again: data.get("again") === "on",
      remove: data.get("remove") === "on",
      remember: data.get("remember") === "on",
    };
    setError(null);
    startTransition(async () => {
      const result = await finishListItemAction(choice);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      close();
      offerUndo(result.notice, result.undo);
    });
  }

  function unmark() {
    setError(null);
    startTransition(async () => {
      const result = await unfinishAction(item.media.id);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      close();
      offerUndo(
        `“${result.title}” için “${label}” işaretin kaldırıldı${result.count > 1 ? `; günlüğündeki ${result.count} kaydı da silindi` : ""}.`,
        result.undo,
      );
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold leading-snug wrap-anywhere">
          <MediaTitle media={item.media} />
        </h2>
        <p className="text-sm text-muted-foreground">
          {marked
            ? `“${label}” olarak işaretli. Günü değiştirebilir, yeniden ${label.toLocaleLowerCase("tr")} diye günlüğüne yeni bir kayıt ekleyebilir ya da işareti kaldırabilirsin.`
            : `“${label}” olarak işaretle. Günlüğüne ve profilinde bitirdiklerinin arasına girer.`}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={fid("day")}>Ne zaman?</Label>
        <Input
          id={fid("day")}
          type="date"
          name="day"
          required
          defaultValue={toDayValue(item.finish?.finishedAt ?? new Date())}
          max={toDayValue(new Date())}
          className="w-auto"
        />
      </div>
      {marked ? (
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox name="again" className="mt-0.5" />
          <span>
            <span className="block font-medium">{`Yeniden ${label.toLocaleLowerCase("tr")}`}</span>
            <span className="block text-xs text-muted-foreground">Günlüğüne bu gün için yeni bir kayıt ekler. Seçmezsen son kaydın günü değişir.</span>
          </span>
        </label>
      ) : null}
      {setting.automatic ? (
        <p className="text-sm text-muted-foreground">Bu liste bitirdiklerini kendiliğinden çıkarır (Liste ayarları); işaretin profilinde kalır.</p>
      ) : (
        <FinishChoices defaults={defaults} />
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {marked ? (
          <Button size="sm" variant="ghost" disabled={pending} onClick={unmark} className="mr-auto text-destructive">
            İşareti kaldır
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={close}>
          Vazgeç
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          <Check /> Kaydet
        </Button>
      </div>
    </form>
  );
}

function FinishChoices({ defaults }: { defaults: { remove: boolean; remember: boolean } }) {
  return (
    <>
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox name="remove" defaultChecked={defaults.remove} className="mt-0.5" />
        <span>
          <span className="block font-medium">Listeden çıkar</span>
          <span className="block text-xs text-muted-foreground">İşaretin profilinde kalır; öge yalnız bu listeden çıkar.</span>
        </span>
      </label>
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox name="remember" defaultChecked={defaults.remember} className="mt-0.5" />
        <span>
          <span className="block font-medium">Bu liste için seçimimi hatırla</span>
          <span className="block text-xs text-muted-foreground">“Listeden çıkar” bu listede bir dahaki sefere de böyle gelir.</span>
        </span>
      </label>
    </>
  );
}
