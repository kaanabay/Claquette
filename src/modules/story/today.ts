import "server-only";
import { todayIn } from "@/modules/challenges/domain/cadence";
import { storyYear } from "./domain";

/**
 * Today in Turkey, for the story's window. A test run (never on Vercel) may set STORY_TEST_TODAY
 * ("2026-12-30") to see the story out of season.
 */
export function storyToday(): string {
  const fake = process.env.STORY_TEST_TODAY;
  if (fake && !process.env.VERCEL && /^\d{4}-\d{2}-\d{2}$/.test(fake)) return fake;
  return todayIn("Europe/Istanbul");
}

/** The year whose story is open today, or null. */
export const openStoryYear = (): string | null => storyYear(storyToday());
