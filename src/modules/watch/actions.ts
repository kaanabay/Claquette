"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/modules/auth/session";
import { countryName, isWatchCountry } from "./domain";

/** "Hesabım" → "Ülke": a country for "Nerede izlenir", or none (guessed per request again). */
export async function saveCountryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const value = String(formData.get("country") ?? "");
  if (value !== "" && !isWatchCountry(value)) return { error: "Bu ülke için veri yok; listeden bir ülke seç." };
  await db
    .update(users)
    .set({ country: value === "" ? null : value })
    .where(eq(users.id, user.id));
  refresh();
  return { success: value === "" ? "Ülken her seferinde bağlantına göre seçilecek." : `Ülken kaydedildi: ${countryName(value)}.` };
}
