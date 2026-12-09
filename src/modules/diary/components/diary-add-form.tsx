"use client";

import { NotebookPen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Checkbox, Input, Label, Textarea } from "@/components/ui/fields";
import { FieldError, FormMessage } from "@/components/ui/form-message";
import { FreshAfterSubmit } from "@/components/ui/fresh-after-submit";
import { announceAdded } from "@/components/ui/highlight";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFieldId } from "@/components/ui/use-field-id";
import { useFormAction } from "@/components/ui/use-form-action";
import { toDayValue } from "@/lib/short-date";
import { cn } from "@/lib/utils";
import { MediaPicker, useBasket } from "@/modules/media/components/media-picker";
import type { CatalogPick, MediaTypeOption } from "@/modules/media/types";
import { addDiaryEntriesAction } from "../actions";
import { DIARY_NOTE_MAX } from "../domain";
import { RatingField } from "./rating-field";

type Props = { mediaTypes: MediaTypeOption[]; picks: CatalogPick[] };

/**
 * "Günlüğe ekle": what the person finished, found by search, picked from their lists or typed in, on a
 * day (today unless another is picked). A rating and a note go with a single item.
 */
export function DiaryAddForm(props: Props) {
  return (
    <FreshAfterSubmit>
      <DiaryAddFormInner {...props} />
    </FreshAfterSubmit>
  );
}

function DiaryAddFormInner({ mediaTypes, picks }: Props) {
  const { state, pending, formProps } = useFormAction(addDiaryEntriesAction);
  const [picked, setPicked] = useBasket();
  const [manualFilled, setManualFilled] = useState(false);
  const [manualKey, setManualKey] = useState(0);
  const [round, setRound] = useState(0);
  const [handled, setHandled] = useState(state);
  const announced = useRef(state);
  const fid = useFieldId();

  // Announce a clean run and light up the new rows where they are; the page stays put, "Göster" goes to
  // them. Once: effects run again when a hidden route is shown again.
  useEffect(() => {
    if (!state?.success || announced.current === state) return;
    announced.current = state;
    announceAdded(state.success, state.created ?? []);
  }, [state]);

  // After a clean run start over; after a partial one keep the failed items, so they can be fixed or dropped.
  if (state !== handled) {
    setHandled(state);
    const added = state?.added ?? [];
    if (added.length > 0) setPicked((current) => current.filter((item) => !added.includes(item.key)));
    if (state?.success) setRound((value) => value + 1);
    else if (added.includes("manual")) setManualKey((value) => value + 1);
  }

  const count = picked.length + (manualFilled ? 1 : 0);
  return (
    <form {...formProps} className="flex flex-col gap-4">
      <MediaPicker
        key={`picker-${round}`}
        mediaTypes={mediaTypes}
        errors={state?.fieldErrors ?? {}}
        picked={picked}
        onPickedChange={setPicked}
        onManualChange={setManualFilled}
        picks={picks}
        manualKey={manualKey}
        rememberAs="diary"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={fid("day")} className="text-sm font-normal text-muted-foreground">
          Gün
        </Label>
        <Input key={`day-${round}`} id={fid("day")} name="day" type="date" defaultValue={toDayValue(new Date())} max={toDayValue(new Date())} className="h-8 w-auto" />
        <FieldError errors={state?.fieldErrors?.day} />
      </div>
      <div className={cn("flex flex-col gap-4", count > 1 && "hidden")}>
        <RatingField key={`rating-${round}`} name="rating" />
        <div className="flex flex-col gap-2">
          <Textarea key={`note-${round}`} name="note" rows={2} maxLength={DIARY_NOTE_MAX} disabled={count > 1} placeholder="Not (isteğe bağlı) — ne düşündün?" className="min-h-16" aria-label="Not" />
          <FieldError errors={state?.fieldErrors?.note} />
        </div>
      </div>
      {count > 1 ? <p className="text-xs text-muted-foreground">Birden çok öge eklerken puan ve not yazılmaz; sonra her kaydı ayrı düzenleyebilirsin.</p> : null}
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox key={`rewatch-${round}`} name="rewatch" className="mt-0.5" />
        <span>
          <span className="block font-medium">Yeniden</span>
          <span className="block text-xs text-muted-foreground">Daha önce de bitirmiştim. Günlüğünde daha eski bir kaydı olan öge zaten yeniden sayılır.</span>
        </span>
      </label>
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox key={`private-${round}`} name="private" className="mt-0.5" />
        <span>
          <span className="block font-medium">Yalnız ben göreyim</span>
          <span className="block text-xs text-muted-foreground">Seçmezsen gruplarındaki kişiler profilinde görür.</span>
        </span>
      </label>
      <div className={cn("flex flex-col gap-3", count > 0 && "max-sm:sticky max-sm:bottom-0 max-sm:z-20 max-sm:-mx-5 max-sm:border-t max-sm:bg-card/95 max-sm:px-5 max-sm:py-3 max-sm:backdrop-blur")}>
        <FormMessage state={state?.error ? state : undefined} />
        <SubmitButton pending={pending} disabled={count === 0} className="self-start max-sm:self-stretch">
          <NotebookPen /> {count > 1 ? `${count} ögeyi günlüğe ekle` : "Günlüğe ekle"}
        </SubmitButton>
      </div>
    </form>
  );
}
