"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { toActionState } from "@/lib/action-state";
import { requireUser } from "@/modules/auth/session";
import { DIARY_NOTE_MAX } from "@/modules/diary/domain";
import type { ImportSource } from "./domain";
import { decideMatch, matchTitles, PROVIDER_OF, type MatchResult } from "./match";
import { applyList, applyTitles, finishImport, previewTitles, startImport, undoImport, type ApplyListResult, type ApplyResult, type ImportPreview } from "./service";

// The import page's steps, each called directly with a batch the browser sends (the export itself never
// leaves the browser; only titles, days, ratings, rewatch marks and review texts do).

const sourceSchema = z.enum(["letterboxd", "goodreads", "trakt"]);
const keySchema = z.string().min(1).max(600);
/** What each source brings: Letterboxd films, Goodreads books, Trakt films and seasons. */
const MEDIA_OF: Record<ImportSource, readonly ("movie" | "book" | "tv")[]> = { letterboxd: ["movie"], goodreads: ["book"], trakt: ["movie", "tv"] };

const matchSchema = z.object({
  source: sourceSchema,
  titles: z
    .array(
      z.object({
        key: keySchema,
        mediaType: z.enum(["movie", "book", "tv"]),
        title: z.string().trim().min(1).max(300),
        // A book's first publication may be centuries back (a Goodreads export gave 1594), an ancient one before year 1.
        year: z.number().int().min(-5000).max(2100).nullable(),
        creators: z.array(z.string().max(200)).max(10),
        isbns: z.array(z.string().regex(/^[0-9X]{10,13}$/)).max(2),
        tmdb: z.number().int().positive().max(1e9).nullable().optional(),
        season: z.number().int().min(1).max(500).nullable().optional(),
      }),
    )
    .min(1)
    .max(40),
});

type Failure = { error: string };
const failure = (error: unknown, fallback: string): Failure => ({ error: toActionState(error)?.error ?? fallback });

/** Finds a batch of titles in the catalog (or remembers what they were). */
export async function matchImportAction(input: z.input<typeof matchSchema>): Promise<{ results: MatchResult[] } | Failure> {
  const user = await requireUser();
  const parsed = matchSchema.safeParse(input);
  if (!parsed.success) return { error: "Dosyadaki başlıklar okunamadı." };
  const { source, titles } = parsed.data;
  if (titles.some((title) => !MEDIA_OF[source].includes(title.mediaType) || (title.mediaType === "tv") !== (title.season != null))) {
    return { error: "Dosyadaki başlıklar okunamadı." };
  }
  try {
    return { results: await matchTitles(user.id, source, titles) };
  } catch (error) {
    return failure(error, "Başlıklar şu an aranamadı. Biraz sonra yeniden dene.");
  }
}

const candidateSchema = z.object({
  provider: z.string().max(40),
  externalId: z.string().min(1).max(100),
  mediaType: z.string().max(20),
  title: z.string().max(500),
  originalTitle: z.string().max(500).nullable(),
  year: z.number().int().nullable(),
  creators: z.array(z.string().max(200)).max(10),
  imageUrl: z.url().max(1000).nullable(),
  seasonNumber: z.number().int().min(1).optional(),
  episodes: z.number().int().min(0).nullable().optional(),
});

const decideSchema = z.object({ source: sourceSchema, key: keySchema, choice: candidateSchema.nullable() });

/** The person's pick for a title the import wasn't sure of (or "none of them"). */
export async function decideImportMatchAction(input: z.input<typeof decideSchema>): Promise<{ result: MatchResult } | Failure> {
  const user = await requireUser();
  const parsed = decideSchema.safeParse(input);
  if (!parsed.success) return { error: "Seçim kaydedilemedi." };
  const { source, key, choice } = parsed.data;
  // A person picks films and books (a season is found by its series' TMDB id, or not at all).
  const mediaType = MEDIA_OF[source][0];
  if (choice && (choice.mediaType !== mediaType || !PROVIDER_OF[mediaType].includes(choice.provider) || choice.seasonNumber !== undefined)) {
    return { error: "Seçim kaydedilemedi." };
  }
  try {
    return { result: await decideMatch(user.id, source, key, choice) };
  } catch (error) {
    return failure(error, "Seçim kaydedilemedi.");
  }
}

const watchSchema = z.object({
  key: keySchema,
  day: z.iso.date().nullable(),
  rating: z.number().int().min(1).max(10).nullable(),
  rewatch: z.boolean(),
  note: z.string().max(DIARY_NOTE_MAX).nullable(),
  keep: z.boolean().optional(),
});
const titlesSchema = z.array(z.object({ key: keySchema, watches: z.array(watchSchema).max(200) })).min(1).max(40);

const previewSchema = z.object({ source: sourceSchema, titles: titlesSchema });

/** What a batch would do, written nowhere. */
export async function previewImportAction(input: z.input<typeof previewSchema>): Promise<{ preview: ImportPreview } | Failure> {
  const user = await requireUser();
  const parsed = previewSchema.safeParse(input);
  if (!parsed.success) return { error: "Dosyadaki kayıtlar okunamadı." };
  try {
    return { preview: await previewTitles(user.id, parsed.data.source, parsed.data.titles) };
  } catch (error) {
    return failure(error, "Önizleme hazırlanamadı.");
  }
}

/** Starts writing (or continues the run a closed page left). */
export async function startImportAction(source: ImportSource): Promise<{ importId: string } | Failure> {
  const user = await requireUser();
  const parsed = sourceSchema.safeParse(source);
  if (!parsed.success) return { error: "Bilinmeyen kaynak." };
  try {
    return { importId: await startImport(user.id, parsed.data) };
  } catch (error) {
    return failure(error, "Aktarım başlatılamadı.");
  }
}

const applySchema = z.object({ importId: z.uuid(), isPrivate: z.boolean(), titles: titlesSchema });

export async function applyImportAction(input: z.input<typeof applySchema>): Promise<{ result: ApplyResult } | Failure> {
  const user = await requireUser();
  const parsed = applySchema.safeParse(input);
  if (!parsed.success) return { error: "Dosyadaki kayıtlar okunamadı." };
  try {
    return { result: await applyTitles(user.id, parsed.data.importId, parsed.data.titles, parsed.data.isPrivate) };
  } catch (error) {
    return failure(error, "Kayıtlar yazılamadı.");
  }
}

const listSchema = z.object({
  importId: z.uuid(),
  list: z.object({ key: keySchema, title: z.string().trim().min(1).max(200), description: z.string().max(DIARY_NOTE_MAX).nullable() }),
  items: z.array(z.object({ titleKey: keySchema, note: z.string().max(DIARY_NOTE_MAX).nullable() })).min(1).max(60),
});

export async function applyImportListAction(input: z.input<typeof listSchema>): Promise<{ result: ApplyListResult } | Failure> {
  const user = await requireUser();
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) return { error: "Liste okunamadı." };
  try {
    return { result: await applyList(user.id, parsed.data.importId, parsed.data.list, parsed.data.items) };
  } catch (error) {
    return failure(error, "Liste yazılamadı.");
  }
}

/** `kept` is false when the run wrote nothing and was left out of the history. */
export async function finishImportAction(importId: string): Promise<{ kept: boolean } | Failure> {
  const user = await requireUser();
  let kept: boolean;
  try {
    kept = await finishImport(user.id, importId);
  } catch (error) {
    return failure(error, "Aktarım bitirilemedi.");
  }
  refresh();
  return { kept };
}

/** "Geri al" on an import. */
export async function undoImportAction(importId: string): Promise<{ notice: string } | Failure> {
  const user = await requireUser();
  try {
    const { deleted, restored, lists, listItems, finishes } = await undoImport(user.id, importId);
    refresh();
    const parts = [
      `${deleted} kayıt silindi`,
      restored > 0 ? `${restored} kayıt eski hâline döndü` : null,
      lists > 0 ? `${lists} liste silindi` : null,
      listItems > 0 ? `${listItems} öge listesine geri kondu` : null,
      finishes > 0 ? `${finishes} ortak liste işareti geri alındı` : null,
    ].filter(Boolean);
    return { notice: `Aktarım geri alındı: ${parts.join(", ")}.` };
  } catch (error) {
    return failure(error, "Geri alınamadı.");
  }
}
