"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionState, type BatchResult, batchState, toActionState, validationErrors } from "@/lib/action-state";
import { daySchema, formValues } from "@/lib/forms";
import { toDayValue } from "@/lib/short-date";
import { requireUser } from "@/modules/auth/session";
import { readMediaToAdd } from "@/modules/media/input";
import { leftListsNotice, sharedFinishedNotice } from "@/modules/lists/finishes";
import { deletedNotice, DIARY_NOTE_MAX, diarySnapshotSchema, loggedNotice, type DiarySnapshot } from "./domain";
import { addDiaryEntries, deleteDiaryEntry, restoreDiaryEntries, updateDiaryEntry } from "./service";

const ratingSchema = z.union([z.literal("").transform(() => null), z.coerce.number().int().min(1, "Puan 1 ile 10 arasında.").max(10, "Puan 1 ile 10 arasında.")]);
const noteSchema = z
  .string()
  .trim()
  .max(DIARY_NOTE_MAX, `Not en fazla ${DIARY_NOTE_MAX} karakter.`)
  .optional()
  .transform((value) => value || null);
const checkbox = z
  .string()
  .optional()
  .transform((value) => value === "on");

const logSchema = z.object({
  day: z.union([daySchema, z.literal("")]).optional(),
  rating: ratingSchema.optional().transform((value) => value ?? null),
  rewatch: checkbox,
  note: noteSchema,
  private: checkbox,
});

/** "Günlüğe ekle": the picked items on a day (today when none is given), each on its own. */
export async function addDiaryEntriesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = logSchema.safeParse(values);
  const media = readMediaToAdd(values);
  if (!parsed.success || !media.ok) return validationErrors([parsed.error, media.ok ? undefined : media.error]);
  if (media.items.length === 0) return { error: "Günlüğe eklemek için en az bir öge seç." };
  const { day, rating, rewatch, note } = parsed.data;
  let result: BatchResult & { removed: { listTitle: string }[]; shared: { challengeTitle: string }[] };
  try {
    result = await addDiaryEntries(user.id, media.items, { day: day || toDayValue(new Date()), rating, rewatch, note, isPrivate: parsed.data.private });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  const left = [leftListsNotice(result.removed.map((removal) => removal.listTitle)), sharedFinishedNotice(result.shared.map((finish) => finish.challengeTitle))]
    .filter(Boolean)
    .join(" ");
  const state = batchState(result, (count) => loggedNotice(count, media.items.find((item) => result.added.includes(item.key))?.label));
  return left && state?.success ? { ...state, success: `${state.success} ${left}` } : state;
}

const updateSchema = z.object({
  id: z.uuid(),
  // Empty = no day (a row finished elsewhere, date unknown, keeps it so until one is given).
  day: z.union([daySchema, z.literal("").transform(() => null)]),
  rating: z.number().int().min(1).max(10).nullable(),
  rewatch: z.boolean(),
  note: z.string().trim().max(DIARY_NOTE_MAX, `Not en fazla ${DIARY_NOTE_MAX} karakter.`),
  isPrivate: z.boolean(),
});

/** The edit dialog's "Kaydet"; called directly. */
export async function updateDiaryEntryAction(input: z.input<typeof updateSchema>): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser();
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Kaydedilemedi." };
  const { id, note, ...fields } = parsed.data;
  try {
    await updateDiaryEntry(user.id, id, { ...fields, note: note || null });
  } catch (error) {
    return { error: toActionState(error)?.error ?? "Kaydedilemedi." };
  }
  refresh();
  return { ok: true };
}

/** "Sil" on a row; hands the row back for the notice's "Geri al". */
export async function deleteDiaryEntryAction(id: string): Promise<{ error: string } | { notice: string; snapshot: DiarySnapshot }> {
  const user = await requireUser();
  if (!z.uuid().safeParse(id).success) return { error: "Kayıt bulunamadı." };
  try {
    const { title, snapshot } = await deleteDiaryEntry(user.id, id);
    refresh();
    return { notice: deletedNotice(title), snapshot };
  } catch (error) {
    return { error: toActionState(error)?.error ?? "Silinemedi." };
  }
}

export async function restoreDiaryEntryAction(snapshot: DiarySnapshot): Promise<ActionState> {
  const user = await requireUser();
  const parsed = diarySnapshotSchema.safeParse(snapshot);
  if (!parsed.success) return { error: "Geri alınamadı." };
  await restoreDiaryEntries(user.id, [parsed.data]);
  refresh();
  return undefined;
}
