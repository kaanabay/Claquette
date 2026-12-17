import "server-only";
import { and, between, eq, gte, inArray, isNotNull, lt, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { challenges, diaryEntries, entries, entryProgress, groupMembers, groups, mediaItems, mediaTypes, users } from "@/db/schema";
import { qualified } from "@/db/sql";
import { toDayValue } from "@/lib/short-date";
import { ROUNDLESS_KEYS } from "@/modules/challenges/domain/strategies";
import { loadDiary } from "@/modules/diary/queries";
import { monthName, monthShort, watchesIn, yearSummary } from "@/modules/diary/year";
import { titleColumns } from "@/modules/media/columns";
import { formatTitle } from "@/modules/media/titles";
import { busiestDay, dayMonth, dayRange, groupYear, longestStreak, storySlides, typeLine, yearIsRunning, type Slide } from "./domain";

// Timestamps are read as Turkey's days in code (`toDayValue`); the query takes a day more on each side.
// Text, not Date: a bare sql`` expression gives the driver no column type to write a Date with.
const around = (year: string) => ({ from: `${Number(year) - 1}-12-31T00:00:00Z`, to: `${Number(year) + 1}-01-02T00:00:00Z` });

/**
 * Whether someone has a story for the year: something of theirs finished in it (the diary, their shared
 * lists), or something finished in one of their groups' shared lists by its members. The home page's
 * banner and the notification ask this; the story's page reads everything.
 */
export async function hasStory(userId: string, year: string): Promise<boolean> {
  const [diary, shared] = await Promise.all([
    db
      .select({ id: diaryEntries.id })
      .from(diaryEntries)
      .where(and(eq(diaryEntries.userId, userId), between(diaryEntries.watchedOn, `${year}-01-01`, `${year}-12-31`)))
      .limit(1),
    db
      .select({ entryId: entryProgress.entryId })
      .from(entryProgress)
      .innerJoin(entries, eq(entries.id, entryProgress.entryId))
      .innerJoin(challenges, eq(challenges.id, entries.challengeId))
      .innerJoin(groupMembers, and(eq(groupMembers.groupId, challenges.groupId), eq(groupMembers.userId, userId)))
      .where(
        and(
          eq(entryProgress.status, "completed"),
          sql`(coalesce(${entryProgress.completedAt}, ${entryProgress.updatedAt}) at time zone 'Europe/Istanbul')::date between ${`${year}-01-01`} and ${`${year}-12-31`}`,
          sql`(${entryProgress.userId} = ${userId} or (${notInArray(challenges.strategy, ROUNDLESS_KEYS)} and exists (
            select 1 from group_members finisher
            where finisher.group_id = ${qualified(challenges.groupId)} and finisher.user_id = ${qualified(entryProgress.userId)})))`,
        ),
      )
      .limit(1),
  ]);
  return diary.length > 0 || shared.length > 0;
}

/** An item on a card: its name, cover and type. */
export type StoryItem = { id: string; title: string; imageUrl: string | null; icon: string };

type Person = { id: string; name: string; avatar: string | null };

/** A group's card. */
export type GroupCard = {
  id: string;
  name: string;
  finishes: number;
  lists: number;
  together: number;
  mine: number;
  top: (StoryItem & { people: number }) | null;
  favourite: (StoryItem & { average: number; ratings: number }) | null;
  finisher: (Person & { count: number }) | null;
  suggester: (Person & { count: number }) | null;
};

/** Everything the story's cards show, worded on the server (the cards hold no rules). */
export type StoryView = {
  year: string;
  /** 30–31 December: the year isn't over yet. */
  running: boolean;
  person: Person & { firstName: string };
  slides: Slide[];
  personal: {
    watches: number;
    items: number;
    rewatches: number;
    types: { slug: string; icon: string; line: string }[];
    months: number[];
    monthNames: string[];
    /** "Oca", for the chart's columns. */
    monthShorts: string[];
    busiestMonth: { index: number; name: string; count: number } | null;
    streak: { days: number; range: string } | null;
    busiestDay: { day: string; count: number } | null;
    first: StoryItem & { day: string };
    last: StoryItem & { day: string };
    averageRating: number | null;
    ratingCount: number;
    topRated: (StoryItem & { rating: number })[];
    topCreators: { name: string; count: number }[];
  } | null;
  groups: GroupCard[];
};

type CardMedia = { id: string; title: string; originalTitle: string | null; internationalTitle: string | null; seasonNumber: number | null; imageUrl: string | null };
const storyItem = (media: CardMedia, icon: string): StoryItem => ({ id: media.id, title: formatTitle(media), imageUrl: media.imageUrl, icon });

/**
 * Someone's story of the year: their own year (every row of their diary and their shared lists' finishes,
 * as their year page counts it) and their groups' year in the shared lists (never an "Öneri kutusu": what
 * two people suggest each other stays between them).
 */
export async function getStory(userId: string, year: string, today: string): Promise<StoryView | null> {
  const [[person], memberships] = await Promise.all([
    db.select({ id: users.id, name: users.name, avatar: users.avatarVersion }).from(users).where(eq(users.id, userId)).limit(1),
    db
      .select({ id: groups.id, name: groups.name })
      .from(groupMembers)
      .innerJoin(groups, eq(groups.id, groupMembers.groupId))
      .where(eq(groupMembers.userId, userId)),
  ]);
  if (!person) return null;
  const groupIds = memberships.map((group) => group.id);
  const { from, to } = around(year);
  const finishedAt = sql<Date>`coalesce(${entryProgress.completedAt}, ${entryProgress.updatedAt})`.mapWith((value) => new Date(value));
  const [rows, members, finishes, suggestions] = await Promise.all([
    loadDiary(userId, { groupIds, viewer: "owner" }),
    groupIds.length === 0
      ? Promise.resolve([])
      : db
          .select({ groupId: groupMembers.groupId, id: users.id, name: users.name, avatar: users.avatarVersion })
          .from(groupMembers)
          .innerJoin(users, eq(users.id, groupMembers.userId))
          .where(inArray(groupMembers.groupId, groupIds)),
    groupIds.length === 0
      ? Promise.resolve([])
      : db
          .select({
            groupId: challenges.groupId,
            listId: challenges.id,
            userId: entryProgress.userId,
            mediaId: entries.mediaItemId,
            rating: entryProgress.rating,
            at: finishedAt,
          })
          .from(entryProgress)
          .innerJoin(entries, eq(entries.id, entryProgress.entryId))
          .innerJoin(challenges, eq(challenges.id, entries.challengeId))
          .where(
            and(
              inArray(challenges.groupId, groupIds),
              notInArray(challenges.strategy, ROUNDLESS_KEYS),
              eq(entryProgress.status, "completed"),
              gte(sql`coalesce(${entryProgress.completedAt}, ${entryProgress.updatedAt})`, from),
              lt(sql`coalesce(${entryProgress.completedAt}, ${entryProgress.updatedAt})`, to),
            ),
          ),
    groupIds.length === 0
      ? Promise.resolve([])
      : db
          .select({ groupId: challenges.groupId, userId: entries.suggestedBy, at: entries.createdAt })
          .from(entries)
          .innerJoin(challenges, eq(challenges.id, entries.challengeId))
          .where(
            and(
              inArray(challenges.groupId, groupIds),
              notInArray(challenges.strategy, ROUNDLESS_KEYS),
              isNotNull(entries.suggestedBy),
              gte(entries.createdAt, new Date(from)),
              lt(entries.createdAt, new Date(to)),
            ),
          ),
  ]);

  // The person's own year, as their year page counts it.
  const summary = yearSummary(rows, year);
  const days = watchesIn(rows, year).map((watch) => watch.day);
  const streak = longestStreak(days);
  const peakDay = busiestDay(days);
  const item = (row: { media: CardMedia; type: { icon: string } }) => storyItem(row.media, row.type.icon);
  const personal: StoryView["personal"] = summary
    ? {
        watches: summary.watches,
        items: summary.items,
        rewatches: summary.rewatches,
        types: summary.types.map((type) => ({ slug: type.slug, icon: type.icon, line: typeLine(type) })),
        months: summary.months,
        monthNames: summary.months.map((_, index) => monthName(index)),
        monthShorts: summary.months.map((_, index) => monthShort(index)),
        busiestMonth: summary.busiestMonth ? { ...summary.busiestMonth, name: monthName(summary.busiestMonth.index) } : null,
        streak: streak ? { days: streak.days, range: dayRange(streak.from, streak.to) } : null,
        busiestDay: peakDay ? { day: dayMonth(peakDay.day), count: peakDay.count } : null,
        first: { ...item(summary.first), day: dayMonth(summary.first.day) },
        last: { ...item(summary.last), day: dayMonth(summary.last.day) },
        averageRating: summary.averageRating,
        ratingCount: summary.ratingCount,
        topRated: summary.topRated.map((row) => ({ ...item(row), rating: row.rating ?? 0 })),
        topCreators: summary.topCreators.slice(0, 3).map(({ name, count }) => ({ name, count })),
      }
    : null;

  // Each group's year in its shared lists.
  const years = memberships.flatMap((group) => {
    const people = members.filter((member) => member.groupId === group.id);
    const result = groupYear({
      year,
      viewerId: userId,
      members: people,
      finishes: finishes
        .filter((finish) => finish.groupId === group.id)
        .map((finish) => ({ userId: finish.userId, listId: finish.listId, mediaId: finish.mediaId, rating: finish.rating, day: toDayValue(finish.at) })),
      suggestions: suggestions
        .filter((row) => row.groupId === group.id && row.userId !== null)
        .map((row) => ({ userId: row.userId ?? "", day: toDayValue(row.at) })),
    });
    return result ? [{ group, people, result }] : [];
  });
  const slides = storySlides({
    personal: personal
      ? {
          watches: personal.watches,
          months: personal.months,
          rhythm: Boolean(personal.streak || personal.busiestDay),
          topRated: personal.topRated.length,
          topCreators: personal.topCreators.length,
        }
      : null,
    groups: years.map(({ group, result }) => ({ id: group.id, finishes: result.finishes })),
  });
  const shown = new Set(slides.flatMap((slide) => (slide.kind === "group" ? [slide.groupId] : [])));
  const cards = years.filter(({ group }) => shown.has(group.id));
  const mediaIds = [...new Set(cards.flatMap(({ result }) => [result.top?.mediaId, result.favourite?.mediaId].filter((id): id is string => Boolean(id))))];
  const media =
    mediaIds.length === 0
      ? []
      : await db
          .select({ id: mediaItems.id, ...titleColumns, imageUrl: mediaItems.imageUrl, icon: mediaTypes.icon })
          .from(mediaItems)
          .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
          .where(inArray(mediaItems.id, mediaIds));
  const mediaById = new Map(media.map((row) => [row.id, storyItem(row, row.icon)]));
  const personOf = (people: readonly (Person & { groupId: string })[], leader: { userId: string; count: number } | null) => {
    const found = leader ? people.find((member) => member.id === leader.userId) : undefined;
    return found && leader ? { id: found.id, name: found.name, avatar: found.avatar, count: leader.count } : null;
  };

  return {
    year,
    running: yearIsRunning(year, today),
    person: { ...person, firstName: person.name.split(" ")[0] },
    slides,
    personal,
    groups: cards.map(({ group, people, result }) => {
      const top = result.top ? mediaById.get(result.top.mediaId) : undefined;
      const favourite = result.favourite ? mediaById.get(result.favourite.mediaId) : undefined;
      return {
        id: group.id,
        name: group.name,
        finishes: result.finishes,
        lists: result.lists,
        together: result.together,
        mine: result.mine,
        top: top && result.top ? { ...top, people: result.top.people } : null,
        favourite: favourite && result.favourite ? { ...favourite, average: result.favourite.average, ratings: result.favourite.ratings } : null,
        finisher: personOf(people, result.finisher),
        suggester: personOf(people, result.suggester),
      };
    }),
  };
}
