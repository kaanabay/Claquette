"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { toActionState } from "@/lib/action-state";
import { requireUser } from "@/modules/auth/session";
import { PROVIDER_AT, PROVIDER_LABEL, syncNotice } from "./domain";
import { connectLetterboxd, disconnect, setConnectionMedia, setConnectionPrivacy, syncNow, type SyncQuestion } from "./service";
import { readMedia } from "./trakt";

// The connections page: connect, "Şimdi eşitle" (asking first when Claquette has other values), the privacy
// of what comes, disconnect.

type Failure = { error: string };
const failure = (error: unknown, fallback: string): Failure => ({ error: toActionState(error)?.error ?? fallback });
const providerSchema = z.enum(["letterboxd", "trakt"]);

export async function connectLetterboxdAction(username: string): Promise<{ notice: string } | Failure> {
  const user = await requireUser();
  try {
    const handle = await connectLetterboxd(user.id, z.string().max(200).parse(username));
    refresh();
    return { notice: `Letterboxd bağlandı (${handle}). Bundan sonra günlüğüne yazdıkların buraya da gelir.` };
  } catch (error) {
    return failure(error, "Bağlanamadı.");
  }
}

const syncSchema = z.object({ provider: providerSchema, keep: z.array(z.string().min(1).max(600)).max(2000).optional() });

/** "Şimdi eşitle": the conflicts to pick from first, or what it did. */
export async function syncNowAction(input: z.input<typeof syncSchema>): Promise<{ notice: string } | SyncQuestion | Failure> {
  const user = await requireUser();
  const parsed = syncSchema.safeParse(input);
  if (!parsed.success) return { error: "Geçersiz istek." };
  try {
    const result = await syncNow(user.id, parsed.data.provider, parsed.data.keep);
    if ("conflicts" in result) return result;
    refresh();
    return { notice: syncNotice(result.provider, { ...result, pending: 0 }) ?? `${PROVIDER_AT[result.provider]} yeni bir şey yok.` };
  } catch (error) {
    return failure(error, "Eşitlenemedi.");
  }
}

export async function setConnectionPrivacyAction(provider: z.input<typeof providerSchema>, isPrivate: boolean): Promise<{ ok: true } | Failure> {
  const user = await requireUser();
  try {
    await setConnectionPrivacy(user.id, providerSchema.parse(provider), z.boolean().parse(isPrivate));
    refresh();
    return { ok: true };
  } catch (error) {
    return failure(error, "Kaydedilemedi.");
  }
}

export async function disconnectAction(provider: z.input<typeof providerSchema>): Promise<{ notice: string } | Failure> {
  const user = await requireUser();
  try {
    const parsed = providerSchema.parse(provider);
    await disconnect(user.id, parsed);
    refresh();
    return { notice: `${PROVIDER_LABEL[parsed]} bağlantısı kaldırıldı. Getirdikleri günlüğünde kalır.` };
  } catch (error) {
    return failure(error, "Kaldırılamadı.");
  }
}

/** What a Trakt connection brings (films, series): at least one. */
export async function setConnectionMediaAction(provider: z.input<typeof providerSchema>, media: string[]): Promise<{ ok: true } | Failure> {
  const user = await requireUser();
  const chosen = readMedia(z.array(z.string().max(20)).max(5).parse(media));
  if (!chosen) return { error: "En az birini seç." };
  try {
    await setConnectionMedia(user.id, providerSchema.parse(provider), chosen);
    refresh();
    return { ok: true };
  } catch (error) {
    return failure(error, "Kaydedilemedi.");
  }
}
