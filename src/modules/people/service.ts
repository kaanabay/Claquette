import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { avatars, users } from "@/db/schema";
import { AppError } from "@/lib/action-state";
import { imageTypeOf, MAX_AVATAR_BYTES } from "./avatar";

/** Keeps the person's profile photo (one; a new one replaces it). The bytes must be a WebP, JPEG or PNG. */
export async function setAvatar(userId: string, bytes: Uint8Array): Promise<void> {
  if (bytes.length > MAX_AVATAR_BYTES) throw new AppError("Fotoğraf çok büyük.");
  const contentType = imageTypeOf(bytes);
  if (!contentType) throw new AppError("Bu dosya bir fotoğraf değil. JPEG, PNG ya da WebP dene.");
  const image = Buffer.from(bytes);
  await db.transaction(async (tx) => {
    await tx
      .insert(avatars)
      .values({ userId, image, contentType })
      .onConflictDoUpdate({ target: avatars.userId, set: { image, contentType, updatedAt: new Date() } });
    await tx.update(users).set({ avatarVersion: Date.now().toString(36) }).where(eq(users.id, userId));
  });
}

/** Deletes the photo; the person shows with their initials again. */
export async function removeAvatar(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(avatars).where(eq(avatars.userId, userId));
    await tx.update(users).set({ avatarVersion: null }).where(eq(users.id, userId));
  });
}
