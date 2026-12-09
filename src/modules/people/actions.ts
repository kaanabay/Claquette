"use server";

import { refresh } from "next/cache";
import { type ActionState, toActionState } from "@/lib/action-state";
import { requireUser } from "@/modules/auth/session";
import { MAX_AVATAR_BYTES } from "./avatar";
import { removeAvatar, setAvatar } from "./service";

/** The photo from "Hesabım", already cut square and made small in the browser (`photo`). */
export async function uploadAvatarAction(formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const photo = formData.get("photo");
  if (!(photo instanceof Blob) || photo.size === 0) return { error: "Fotoğraf gelmedi, tekrar dene." };
  if (photo.size > MAX_AVATAR_BYTES) return { error: "Fotoğraf çok büyük." };
  try {
    await setAvatar(user.id, new Uint8Array(await photo.arrayBuffer()));
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}

export async function removeAvatarAction(): Promise<ActionState> {
  const user = await requireUser();
  try {
    await removeAvatar(user.id);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return undefined;
}
