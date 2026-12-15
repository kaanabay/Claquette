"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, type BatchResult, batchState, toActionState, validationError, validationErrors } from "@/lib/action-state";
import { daySchema, formValues } from "@/lib/forms";
import { requireUser } from "@/modules/auth/session";
import { fromDayValue } from "@/lib/short-date";
import { readMediaToAdd } from "@/modules/media/input";
import { isSortKey, type SortKey } from "@/modules/media/sort";
import { diarySnapshotSchema } from "@/modules/diary/domain";
import { PROGRESS_STATUSES } from "@/modules/entries/labels";
import { isListLayout, LIST_VISIBILITIES, LISTS_ORDERS, MAX_LIST_ITEMS } from "./domain";
import { finishedNotice, leftListsNotice, sharedFinishedNotice } from "./finishes";
import {
  addListItem,
  addListItems,
  createList,
  createListWithItem,
  deleteList,
  finishListItem,
  type FinishUndo,
  type RemovedListItem,
  removeListItem,
  reorderListItems,
  reorderLists,
  restoreListItem,
  restoreListItems,
  setListArchived,
  setListLayout,
  setListsOrder,
  setRemoveWatched,
  undoFinish,
  undoNewList,
  unfinish,
  updateList,
  updateListItemDate,
  updateListItemNote,
} from "./service";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `En fazla ${max} karakter.`)
    .optional()
    .transform((value) => value || null);

const checkbox = z
  .string()
  .optional()
  .transform((value) => value === "on");

const listFieldsSchema = z.object({
  title: z.string().trim().min(1, "Listeye bir ad ver.").max(80, "En fazla 80 karakter."),
  description: optionalText(500),
  visibility: z.enum(LIST_VISIBILITIES, "Görünürlük seç."),
  isRanked: checkbox,
});

export async function createListAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = listFieldsSchema.safeParse(formValues(formData));
  if (!parsed.success) return validationError(parsed.error);
  let listId: string;
  try {
    listId = await createList(user.id, parsed.data);
  } catch (error) {
    return toActionState(error);
  }
  redirect(`/lists/${listId}`);
}

/** Shared plumbing for the list page's small forms: auth, validation, error mapping, refresh. */
async function listAction<T extends z.ZodType>(
  formData: FormData,
  schema: T,
  run: (userId: string, input: z.infer<T>) => Promise<string | void>,
): Promise<ActionState> {
  const user = await requireUser();
  const parsed = schema.safeParse(formValues(formData));
  if (!parsed.success) return validationError(parsed.error, parsed.error.issues[0]?.message);
  let success: string | void;
  try {
    success = await run(user.id, parsed.data);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return success ? { success } : undefined;
}

export async function updateListAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return listAction(formData, listFieldsSchema.extend({ listId: z.uuid() }), async (userId, { listId, ...fields }) => {
    await updateList(userId, listId, fields);
    return "Kaydedildi.";
  });
}

export async function setListVisibilityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return listAction(
    formData,
    z.object({ listId: z.uuid(), visibility: z.enum(LIST_VISIBILITIES) }),
    (userId, { listId, visibility }) => updateList(userId, listId, { visibility }),
  );
}

/** Called directly by the archive button (and its notice's "Geri al"). */
export async function setListArchivedAction(listId: string, archived: boolean): Promise<ActionState> {
  const user = await requireUser();
  if (!z.uuid().safeParse(listId).success) return { error: "Liste bulunamadı." };
  try {
    await setListArchived(user.id, listId, archived === true);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}

export async function deleteListAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const listId = z.uuid().safeParse(formData.get("listId"));
  if (!listId.success) return { error: "Liste bulunamadı." };
  try {
    await deleteList(user.id, listId.data);
  } catch (error) {
    return toActionState(error);
  }
  redirect("/lists");
}

const addItemSchema = z.object({
  listId: z.uuid(),
  note: optionalText(500),
  addedOn: z.union([daySchema, z.literal("")]).optional(),
});

export async function addListItemAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = addItemSchema.safeParse(values);
  const media = readMediaToAdd(values);
  if (!parsed.success || !media.ok) return validationErrors([parsed.error, media.ok ? undefined : media.error]);
  if (media.items.length === 0) return { error: "Eklemek için en az bir öge seç." };
  let result: BatchResult;
  try {
    const addedAt = parsed.data.addedOn ? fromDayValue(parsed.data.addedOn) : undefined;
    result = await addListItems(user.id, parsed.data.listId, media.items, parsed.data.note, addedAt);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return batchState(result, (count) =>
    count === 1 ? `“${media.items.find((item) => result.added.includes(item.key))?.label}” listeye eklendi.` : `${count} öge listeye eklendi.`,
  );
}

const addToListSchema = z.object({ listId: z.uuid(), mediaItemId: z.uuid(), mediaType: z.string().regex(/^[a-z0-9_-]{1,40}$/) });

/**
 * "Listeme ekle" from wherever an item shows (a shared list's card, an item's page, someone's list,
 * another list of one's own): the catalog item goes at the end of one of the person's lists. Called
 * directly; hands back the new row, which the notice's "Geri al" removes.
 */
export async function addToMyListAction(input: {
  listId: string;
  mediaItemId: string;
  mediaType: string;
}): Promise<{ error: string } | { itemId: string }> {
  const user = await requireUser();
  const parsed = addToListSchema.safeParse(input);
  if (!parsed.success) return { error: "Öge eklenemedi." };
  const { listId, mediaItemId, mediaType } = parsed.data;
  try {
    const itemId = await addListItem(user.id, listId, { kind: "catalog", mediaItemId, mediaType }, null);
    refresh();
    return { itemId };
  } catch (error) {
    return { error: toActionState(error)?.error ?? "Öge eklenemedi." };
  }
}

const newListSchema = addToListSchema.omit({ listId: true }).extend({ title: listFieldsSchema.shape.title });

/**
 * "Yeni liste" in "Listeme ekle": a new private, unranked list with the item on it. Called directly;
 * hands back the new list (the menu shows it at once) and the row, for the notice's "Geri al".
 */
export async function createListWithItemAction(input: {
  title: string;
  mediaItemId: string;
  mediaType: string;
}): Promise<{ error: string } | { listId: string; itemId: string; title: string }> {
  const user = await requireUser();
  const parsed = newListSchema.safeParse(input);
  if (!parsed.success) {
    const titleIssue = parsed.error.issues.find((issue) => issue.path[0] === "title");
    return { error: titleIssue?.message ?? "Liste oluşturulamadı." };
  }
  const { title, mediaItemId, mediaType } = parsed.data;
  try {
    const created = await createListWithItem(user.id, title, { kind: "catalog", mediaItemId, mediaType });
    refresh();
    return { ...created, title };
  } catch (error) {
    return { error: toActionState(error)?.error ?? "Liste oluşturulamadı." };
  }
}

/** The notice's "Geri al" after "Yeni liste": the item comes off, and the list goes if it is left empty. */
export async function undoNewListAction(listId: string, itemId: string): Promise<{ error: string } | { deleted: boolean }> {
  const user = await requireUser();
  if (!z.uuid().safeParse(listId).success || !z.uuid().safeParse(itemId).success) return { error: "Liste bulunamadı." };
  try {
    const result = await undoNewList(user.id, listId, itemId);
    refresh();
    return result;
  } catch (error) {
    return { error: toActionState(error)?.error ?? "Geri alınamadı." };
  }
}

/** Called directly (not from a form): removes at once and hands back what "Geri al" needs. */
export async function removeListItemAction(
  itemId: string,
): Promise<{ error: string } | { title: string; removed: RemovedListItem }> {
  const user = await requireUser();
  if (!z.uuid().safeParse(itemId).success) return { error: "Öge bulunamadı." };
  try {
    const result = await removeListItem(user.id, itemId);
    refresh();
    return result;
  } catch (error) {
    const state = toActionState(error);
    return { error: state?.error ?? "Öge çıkarılamadı." };
  }
}

const removedItemSchema = z.object({
  id: z.uuid(),
  listId: z.uuid(),
  mediaItemId: z.uuid(),
  position: z.number().int().min(0),
  note: z.string().max(500).nullable(),
  addedAt: z.coerce.date(),
});

export async function restoreListItemAction(item: RemovedListItem): Promise<ActionState> {
  const user = await requireUser();
  const parsed = removedItemSchema.safeParse(item);
  if (!parsed.success) return { error: "Öge geri alınamadı." };
  try {
    await restoreListItem(user.id, parsed.data);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}

/** "Geri al" after a watch took items off lists by themselves; one that can't come back is left out. */
export async function restoreListItemsAction(items: RemovedListItem[]): Promise<ActionState> {
  const user = await requireUser();
  const parsed = z.array(removedItemSchema).max(MAX_LIST_ITEMS).safeParse(items);
  if (!parsed.success) return { error: "Ögeler geri alınamadı." };
  const restored = await restoreListItems(user.id, parsed.data);
  refresh();
  return restored < parsed.data.length ? { error: `${parsed.data.length - restored} öge geri konamadı.` } : undefined;
}

/**
 * "Günlüğüne eklenen bu listeden çıksın". Turning it on first asks (`existing: "ask"`) and hands back how
 * many finished items the list holds, if any; then "remove" or "keep" decides what happens to them.
 */
export async function setRemoveWatchedAction(
  listId: string,
  on: boolean,
  existing: "ask" | "remove" | "keep",
): Promise<{ error: string } | { count: number } | { removed: RemovedListItem[] }> {
  const user = await requireUser();
  const parsed = z.object({ listId: z.uuid(), on: z.boolean(), existing: z.enum(["ask", "remove", "keep"]) }).safeParse({ listId, on, existing });
  if (!parsed.success) return { error: "Liste bulunamadı." };
  try {
    const result = await setRemoveWatched(user.id, parsed.data.listId, parsed.data.on, parsed.data.existing);
    if ("removed" in result) refresh();
    return result;
  } catch (error) {
    return { error: toActionState(error)?.error ?? "Kaydedilemedi." };
  }
}

const sharedFinishSchema = z.object({
  entryId: z.uuid(),
  challengeTitle: z.string().max(200),
  previous: z.enum(PROGRESS_STATUSES).nullable(),
  leftPool: z.boolean(),
});

const finishChoiceSchema = z.object({ itemId: z.uuid(), day: daySchema, again: z.boolean(), remove: z.boolean(), remember: z.boolean() });

/** Called directly from the "İzledim" dialog; hands back the notice and what its "Geri al" needs. */
export async function finishListItemAction(input: {
  itemId: string;
  day: string;
  again: boolean;
  remove: boolean;
  remember: boolean;
}): Promise<{ error: string } | { notice: string; undo: FinishUndo }> {
  const user = await requireUser();
  const parsed = finishChoiceSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "İşaretlenemedi." };
  const { itemId, day, again, remove, remember } = parsed.data;
  try {
    const result = await finishListItem(user.id, itemId, { day, again, remove, remember });
    refresh();
    const notice = [
      finishedNotice(result.title, result.mediaType, result.removed),
      leftListsNotice(result.alsoLeft, true),
      sharedFinishedNotice(result.undo.shared.map((finish) => finish.challengeTitle)),
    ]
      .filter(Boolean)
      .join(" ");
    return { notice, undo: result.undo };
  } catch (error) {
    return { error: toActionState(error)?.error ?? "İşaretlenemedi." };
  }
}

/** "İşareti kaldır" in the dialog; hands back the diary rows it took off (and how many) for "Geri al". */
export async function unfinishAction(mediaItemId: string): Promise<{ error: string } | { title: string; count: number; undo: FinishUndo }> {
  const user = await requireUser();
  if (!z.uuid().safeParse(mediaItemId).success) return { error: "İşaret bulunamadı." };
  try {
    const result = await unfinish(user.id, mediaItemId);
    refresh();
    return result;
  } catch (error) {
    return { error: toActionState(error)?.error ?? "İşaret kaldırılamadı." };
  }
}

const finishUndoSchema = z.object({
  mediaItemId: z.uuid(),
  created: z.uuid().nullable(),
  changed: z.object({ id: z.uuid(), watchedOn: z.iso.date().nullable() }).nullable(),
  deleted: z.array(diarySnapshotSchema).max(500),
  removed: removedItemSchema.nullable(),
  alsoRemoved: z.array(removedItemSchema).max(MAX_LIST_ITEMS),
  shared: z.array(sharedFinishSchema).max(200),
  list: z.object({ id: z.uuid(), removeWhenFinished: z.boolean().nullable() }).nullable(),
});

export async function undoFinishAction(undo: FinishUndo): Promise<ActionState> {
  const user = await requireUser();
  const parsed = finishUndoSchema.safeParse(undo);
  if (!parsed.success) return { error: "Geri alınamadı." };
  try {
    await undoFinish(user.id, parsed.data);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}

export async function updateListItemNoteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return listAction(formData, z.object({ itemId: z.uuid(), note: optionalText(500) }), async (userId, { itemId, note }) => {
    await updateListItemNote(userId, itemId, note);
    return note ? "Not kaydedildi." : "Not silindi.";
  });
}

export async function updateListItemDateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return listAction(formData, z.object({ itemId: z.uuid(), day: daySchema }), async (userId, { itemId, day }) => {
    await updateListItemDate(userId, itemId, fromDayValue(day));
  });
}

/** Called directly from the order picker: the owner's choice becomes the list's own. */
export async function setListSortAction(listId: string, sort: SortKey): Promise<ActionState> {
  const user = await requireUser();
  if (!z.uuid().safeParse(listId).success || !isSortKey(sort)) return { error: "Sıralama kaydedilemedi." };
  try {
    await updateList(user.id, listId, { sort });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}

/** "Görünüm": the owner's pick for everyone, or a signed-in visitor's own. */
export async function setListLayoutAction(listId: string, layout: string): Promise<ActionState> {
  const user = await requireUser();
  if (!z.uuid().safeParse(listId).success || !isListLayout(layout)) return { error: "Görünüm kaydedilemedi." };
  try {
    await setListLayout(user.id, listId, layout);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}

const reorderSchema = z.object({ listId: z.uuid(), itemIds: z.array(z.uuid()).max(MAX_LIST_ITEMS) });

const listsOrderSchema = z.enum(LISTS_ORDERS);
const listsReorderSchema = z.array(z.uuid()).max(1000);

/** The order of "Listelerim" (and of the "Listeme ekle" menu), picked from the page's sort menu. */
export async function setListsOrderAction(order: string): Promise<ActionState> {
  const user = await requireUser();
  const parsed = listsOrderSchema.safeParse(order);
  if (!parsed.success) return { error: "Sıralama kaydedilemedi." };
  try {
    await setListsOrder(user.id, parsed.data);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}

/** Called directly when a list is dragged to a new place on "Listelerim"; the order becomes manual. */
export async function reorderListsAction(listIds: string[]): Promise<ActionState> {
  const user = await requireUser();
  const parsed = listsReorderSchema.safeParse(listIds);
  if (!parsed.success) return { error: "Sıralama kaydedilemedi." };
  try {
    await reorderLists(user.id, parsed.data);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}

/** Called directly (not from a form) when an item is dragged to a new place. */
export async function reorderListItemsAction(listId: string, itemIds: string[]): Promise<ActionState> {
  const user = await requireUser();
  const parsed = reorderSchema.safeParse({ listId, itemIds });
  if (!parsed.success) return { error: "Sıralama kaydedilemedi." };
  try {
    await reorderListItems(user.id, parsed.data.listId, parsed.data.itemIds);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}
