"use client";

import { Check, MoreHorizontal, Pencil, Trash } from "lucide-react";
import { useId, useState, useTransition, type FormEvent } from "react";
import { Menu } from "@/components/menu";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Label, Textarea } from "@/components/ui/fields";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toaster";
import { useFieldId } from "@/components/ui/use-field-id";
import { toDayValue } from "@/lib/short-date";
import { deleteDiaryEntryAction, restoreDiaryEntryAction, updateDiaryEntryAction } from "../actions";
import { DIARY_NOTE_MAX } from "../domain";
import { RatingField } from "./rating-field";

/** A diary row as its menu changes it. `listTitle`: the list whose visibility it follows, if any. */
export type EditableEntry = {
  id: string;
  title: string;
  day: string | null;
  rating: number | null;
  rewatch: boolean;
  note: string | null;
  isPrivate: boolean;
  listTitle: string | null;
};

const item = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted";

/** "⋯" at the end of the owner's diary row: change it in a dialog, or delete it (with "Geri al"). */
export function DiaryRowMenu({ entry }: { entry: EditableEntry }) {
  const [editing, setEditing] = useState(false);
  const headingId = useId();

  async function remove() {
    const result = await deleteDiaryEntryAction(entry.id);
    if ("error" in result) {
      toast(result.error, { isError: true });
      return;
    }
    toast(result.notice, {
      action: {
        label: "Geri al",
        onClick: async () => {
          const undone = await restoreDiaryEntryAction(result.snapshot);
          if (undone?.error) toast(undone.error, { isError: true });
        },
      },
    });
  }

  return (
    <>
      <Menu
        trigger={<MoreHorizontal className="size-4" />}
        label={`“${entry.title}” kaydı için seçenekler`}
        summaryClassName="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        panelClassName="mt-1 w-44"
      >
        <button type="button" className={item} onClick={() => setEditing(true)}>
          <Pencil className="size-3.5 text-muted-foreground" /> Düzenle
        </button>
        <button type="button" className={`${item} text-destructive`} onClick={() => void remove()}>
          <Trash className="size-3.5" /> Sil
        </button>
      </Menu>
      {/* Outside the menu: a closed <details> would hide it. */}
      <Modal open={editing} onClose={() => setEditing(false)} labelledBy={headingId}>
        <EditForm entry={entry} headingId={headingId} close={() => setEditing(false)} />
      </Modal>
    </>
  );
}

function EditForm({ entry, headingId, close }: { entry: EditableEntry; headingId: string; close: () => void }) {
  const fid = useFieldId();
  const [rating, setRating] = useState(entry.rating);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input = {
      id: entry.id,
      day: String(data.get("day") ?? ""),
      rating,
      rewatch: data.get("rewatch") === "on",
      note: String(data.get("note") ?? ""),
      isPrivate: data.get("private") === "on",
    };
    setError(null);
    startTransition(async () => {
      const result = await updateDiaryEntryAction(input);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      close();
      toast(`“${entry.title}” kaydı güncellendi.`);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-lg font-semibold leading-snug wrap-anywhere">
        {entry.title}
      </h2>
      <div className="flex flex-col gap-2">
        <Label htmlFor={fid("day")}>Gün</Label>
        {/* A row without a day (finished elsewhere) may stay so; one with a day keeps having one. */}
        <Input id={fid("day")} type="date" name="day" required={entry.day !== null} defaultValue={entry.day ?? ""} max={toDayValue(new Date())} className="w-auto" />
      </div>
      <RatingField defaultValue={entry.rating} onChange={setRating} />
      <Textarea name="note" rows={3} maxLength={DIARY_NOTE_MAX} defaultValue={entry.note ?? ""} placeholder="Not (isteğe bağlı)" aria-label="Not" />
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox name="rewatch" defaultChecked={entry.rewatch} className="mt-0.5" />
        <span className="font-medium">Yeniden (daha önce de bitirmiştim)</span>
      </label>
      {entry.listTitle ? (
        <p className="text-xs text-muted-foreground">
          “{entry.listTitle}” listesinde işaretlendi: listen herkese açıksa gruplarındaki kişiler görür, gizliyse yalnız sen.
        </p>
      ) : (
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox name="private" defaultChecked={entry.isPrivate} className="mt-0.5" />
          <span>
            <span className="block font-medium">Yalnız ben göreyim</span>
            <span className="block text-xs text-muted-foreground">Seçmezsen gruplarındaki kişiler profilinde görür.</span>
          </span>
        </label>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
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
