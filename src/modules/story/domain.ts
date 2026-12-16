// The year-end story ("2026 hikâyen"): once a year, from 30 December to the end of 15 January (Turkey's
// days), a short run of cards about the year that ends. The year's numbers page stays open all year; this
// is the once-a-year telling of it. Pure rules: when it is open, what its cards say, which cards show.

import { progressLabel } from "@/modules/entries/labels";
import { typeNoun } from "@/modules/lists/domain";
import type { PushMessage } from "@/modules/push/domain";

/** The story's first day (month-day): 30 December... */
export const STORY_OPENS = "12-30";
/** ...and its last day, in the next year: 15 January. */
export const STORY_LAST_DAY = "01-15";

/** The year whose story is open on `today` ("2026-12-30" → "2026", "2027-01-15" → "2026"); null outside the window. */
export function storyYear(today: string): string | null {
  const monthDay = today.slice(5, 10);
  const year = Number(today.slice(0, 4));
  if (monthDay >= STORY_OPENS) return String(year);
  if (monthDay <= STORY_LAST_DAY) return String(year - 1);
  return null;
}

/** Whether the year is still running while its story is open (30–31 December): its last item may still change. */
export const yearIsRunning = (year: string, today: string): boolean => today.startsWith(`${year}-`);

/** What the daily reminder remembers having said about a year's story. */
export const storyKey = (year: string): string => `story:${year}`;

/** The phone notification as the story opens. It says nothing of what is in it. */
export function storyPush(year: string): PushMessage {
  return {
    title: `${year} hikâyen hazır`,
    body: "Bir yılın kısa bir özeti seni bekliyor. 15 Ocak'a kadar burada.",
    url: "/story",
    tag: "story",
  };
}

/** The day after "2026-03-31": "2026-04-01". */
function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** The longest run of days in a row with something finished (the earliest of a tie); null below two days. */
export function longestStreak(days: readonly string[]): { days: number; from: string; to: string } | null {
  const sorted = [...new Set(days)].sort();
  let best: { days: number; from: string; to: string } | null = null;
  let start = 0;
  for (let index = 1; index <= sorted.length; index += 1) {
    if (index < sorted.length && nextDay(sorted[index - 1]) === sorted[index]) continue;
    const length = index - start;
    if (!best || length > best.days) best = { days: length, from: sorted[start], to: sorted[index - 1] };
    start = index;
  }
  return best && best.days >= 2 ? best : null;
}

/** The day with the most watches (the earliest of a tie); null when no day has two. */
export function busiestDay(days: readonly string[]): { day: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const day of days) counts.set(day, (counts.get(day) ?? 0) + 1);
  let best: { day: string; count: number } | null = null;
  for (const [day, count] of [...counts].sort(([a], [b]) => a.localeCompare(b))) {
    if (!best || count > best.count) best = { day, count };
  }
  return best && best.count >= 2 ? best : null;
}

const DAY_MONTH = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });

/** "2026-03-12" → "12 Mart". */
export const dayMonth = (day: string): string => DAY_MONTH.format(new Date(`${day}T00:00:00Z`));

/** "12–17 Mart", "28 Şubat – 3 Mart". */
export function dayRange(from: string, to: string): string {
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8, 10))}–${dayMonth(to)}`;
  return `${dayMonth(from)} – ${dayMonth(to)}`;
}

/** What one did with a media type, to them: "izledin", "okudun", "dinledin", "bitirdin". */
export function doneVerb(mediaType: string): string {
  return progressLabel("completed", mediaType).toLocaleLowerCase("tr-TR").replace(/m$/, "n");
}

/** "38 film izledin", "12 kitap okudun"; a type without a word of its own goes by its name. */
export function typeLine(type: { slug: string; label: string; count: number }): string {
  return `${type.count} ${typeNoun(type.slug) ?? type.label.toLocaleLowerCase("tr-TR")} ${doneVerb(type.slug)}`;
}

/** A finish in one of a group's shared lists (an item a member finished there, on its day). */
export type GroupFinish = { userId: string; listId: string; mediaId: string; day: string; rating: number | null };

/** A group's year in its shared lists, from what its members did there. */
export type GroupYear = {
  /** Finishes of the year by the members. */
  finishes: number;
  /** Shared lists that had at least one. */
  lists: number;
  /** Different items at least two members finished. */
  together: number;
  /** The viewer's own finishes there. */
  mine: number;
  /** The item the most members finished (at least two), the better rated of a tie. */
  top: { mediaId: string; people: number } | null;
  /** The best average rating among items at least two members rated. */
  favourite: { mediaId: string; average: number; ratings: number } | null;
  /** Who finished the most (the first by name of a tie). */
  finisher: { userId: string; count: number } | null;
  /** Who suggested the most (items added to the lists). */
  suggester: { userId: string; count: number } | null;
};

/**
 * A group's year: finishes and suggestions of the year by its members (`members`, by id and name; anyone else's
 * are left out). Null when no member finished anything there that year.
 */
export function groupYear(input: {
  year: string;
  viewerId: string;
  members: readonly { id: string; name: string }[];
  finishes: readonly GroupFinish[];
  /** One per item a member added that year, by its day. */
  suggestions: readonly { userId: string; day: string }[];
}): GroupYear | null {
  const names = new Map(input.members.map((member) => [member.id, member.name]));
  const finishes = input.finishes.filter((finish) => names.has(finish.userId) && finish.day.startsWith(`${input.year}-`));
  if (finishes.length === 0) return null;

  const items = new Map<string, { people: Set<string>; ratings: number[]; first: string }>();
  for (const finish of finishes) {
    const item = items.get(finish.mediaId) ?? { people: new Set<string>(), ratings: [], first: finish.day };
    item.people.add(finish.userId);
    if (finish.rating !== null) item.ratings.push(finish.rating);
    if (finish.day < item.first) item.first = finish.day;
    items.set(finish.mediaId, item);
  }
  const average = (ratings: readonly number[]) => (ratings.length ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : 0);
  const shared = [...items].filter(([, item]) => item.people.size >= 2);
  const [top] = shared.sort(
    ([, a], [, b]) => b.people.size - a.people.size || average(b.ratings) - average(a.ratings) || a.first.localeCompare(b.first),
  );
  const [favourite] = [...items]
    .filter(([, item]) => item.ratings.length >= 2)
    .sort(([, a], [, b]) => average(b.ratings) - average(a.ratings) || b.ratings.length - a.ratings.length || a.first.localeCompare(b.first));

  const leader = (counts: Map<string, number>) => {
    const [best] = [...counts].sort(([a, countA], [b, countB]) => countB - countA || (names.get(a) ?? "").localeCompare(names.get(b) ?? "", "tr"));
    return best ? { userId: best[0], count: best[1] } : null;
  };
  const tally = (rows: readonly { userId: string }[]) => {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.userId, (counts.get(row.userId) ?? 0) + 1);
    return counts;
  };
  const suggestions = input.suggestions.filter((row) => names.has(row.userId) && row.day.startsWith(`${input.year}-`));

  return {
    finishes: finishes.length,
    lists: new Set(finishes.map((finish) => finish.listId)).size,
    together: shared.length,
    mine: finishes.filter((finish) => finish.userId === input.viewerId).length,
    top: top ? { mediaId: top[0], people: top[1].people.size } : null,
    favourite: favourite ? { mediaId: favourite[0], average: Math.round(average(favourite[1].ratings) * 10) / 10, ratings: favourite[1].ratings.length } : null,
    finisher: leader(tally(finishes)),
    suggester: leader(tally(suggestions)),
  };
}

/** The story's cards, in order. */
export type Slide =
  | { kind: "cover" }
  | { kind: "count" }
  | { kind: "months" }
  | { kind: "rhythm" }
  | { kind: "firstLast" }
  | { kind: "favourites" }
  | { kind: "creators" }
  | { kind: "group"; groupId: string }
  | { kind: "end" };

/** At most this many groups get a card of their own (those with the most finishes). */
export const STORY_GROUPS = 3;

/** Which cards a story shows: only those with something to say. */
export function storySlides(input: {
  personal: {
    watches: number;
    months: readonly number[];
    rhythm: boolean;
    topRated: number;
    topCreators: number;
  } | null;
  groups: readonly { id: string; finishes: number }[];
}): Slide[] {
  const slides: Slide[] = [{ kind: "cover" }];
  const personal = input.personal;
  if (personal && personal.watches > 0) {
    slides.push({ kind: "count" });
    if (personal.months.filter((count) => count > 0).length >= 2) slides.push({ kind: "months" });
    if (personal.rhythm) slides.push({ kind: "rhythm" });
    if (personal.watches >= 2) slides.push({ kind: "firstLast" });
    if (personal.topRated > 0) slides.push({ kind: "favourites" });
    if (personal.topCreators > 0) slides.push({ kind: "creators" });
  }
  const groups = [...input.groups].filter((group) => group.finishes > 0).sort((a, b) => b.finishes - a.finishes);
  for (const group of groups.slice(0, STORY_GROUPS)) slides.push({ kind: "group", groupId: group.id });
  slides.push({ kind: "end" });
  return slides;
}
