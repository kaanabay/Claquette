import "server-only";
import { and, asc, count, countDistinct, desc, eq, inArray, isNull, lte, ne, notInArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  challengeParticipants,
  challenges,
  diaryEntries,
  entries,
  entryProgress,
  groupMembers,
  groups,
  listItems,
  listLayoutChoices,
  lists,
  mediaItems,
  mediaTypes,
  users,
} from "@/db/schema";
import { searchText, type FilterKey } from "@/lib/search-text";
import { fromDayValue } from "@/lib/short-date";
import { isUuid } from "@/lib/utils";
import { ROUNDLESS_KEYS } from "@/modules/challenges/domain/strategies";
import { entryIsVisible } from "@/modules/diary/domain";
import { titleColumns } from "@/modules/media/columns";
import { describeExisting } from "@/modules/media/keys";
import { type SortKey, sortRows } from "@/modules/media/sort";
import type { CatalogPick } from "@/modules/media/types";
import {
  addTargetsOf,
  canViewList,
  describeItemCounts,
  layoutFor,
  orderLists,
  type ListLayout,
  type ListsOrder,
  type ListVisibility,
  type Viewer,
} from "./domain";
import { itemFinish, latestFinishes, type ItemFinish } from "./finishes";
import { sortKinds, type PickCandidate, type PickKind } from "./random-pick";

const COVERS_PER_CARD = 4;

export type ListCover = { imageUrl: string | null; title: string; icon: string };

/** A media type a list holds, and how many of it: for the type filter on "Listelerim". */
export type ListType = { slug: string; label: string; icon: string; total: number };

/** Item counts per media type and the first covers, for cards and previews. */
async function loadListStats(listIds: string[]) {
  if (listIds.length === 0) {
    return { labels: new Map<string, string>(), totals: new Map<string, number>(), types: new Map<string, ListType[]>(), covers: new Map<string, ListCover[]>() };
  }

  const ranked = db
    .select({
      listId: listItems.listId,
      imageUrl: mediaItems.imageUrl,
      title: mediaItems.title,
      icon: mediaTypes.icon,
      rank: sql<number>`row_number() over (partition by ${listItems.listId} order by ${listItems.position}, ${listItems.addedAt})`.as("rank"),
    })
    .from(listItems)
    .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaItemId))
    .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
    .where(inArray(listItems.listId, listIds))
    .as("ranked");

  const [counts, coverRows] = await Promise.all([
    db
      .select({ listId: listItems.listId, mediaType: mediaItems.mediaType, label: mediaTypes.label, icon: mediaTypes.icon, total: count() })
      .from(listItems)
      .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaItemId))
      .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
      .where(inArray(listItems.listId, listIds))
      .groupBy(listItems.listId, mediaItems.mediaType, mediaTypes.label, mediaTypes.icon),
    db.select().from(ranked).where(lte(ranked.rank, COVERS_PER_CARD)).orderBy(ranked.listId, ranked.rank),
  ]);

  const labels = new Map<string, string>();
  const totals = new Map<string, number>();
  const types = new Map<string, ListType[]>();
  for (const id of listIds) {
    const own = counts.filter((row) => row.listId === id);
    labels.set(id, describeItemCounts(own));
    totals.set(id, own.reduce((sum, row) => sum + row.total, 0));
    types.set(
      id,
      own.map((row) => ({ slug: row.mediaType, label: row.label, icon: row.icon, total: row.total })).sort((a, b) => b.total - a.total),
    );
  }
  const covers = new Map<string, ListCover[]>();
  for (const row of coverRows) {
    covers.set(row.listId, [...(covers.get(row.listId) ?? []), { imageUrl: row.imageUrl, title: row.title, icon: row.icon }]);
  }
  return { labels, totals, types, covers };
}

/** Which visibilities a viewer may see (`canViewList`), as a filter. */
function visibleTo(viewer: Viewer) {
  if (viewer === "owner") return undefined;
  return viewer === "contact" ? ne(lists.visibility, "private") : eq(lists.visibility, "public");
}

/** How the person orders their lists ("Listelerim"). */
export async function getListsOrder(userId: string): Promise<ListsOrder> {
  const [row] = await db.select({ order: users.listsOrder }).from(users).where(eq(users.id, userId)).limit(1);
  return row?.order ?? "updated";
}

/**
 * A person's personal lists in their order (`orderLists`), archived ones last; `visibleTo` for someone
 * else looking (a profile).
 */
export async function listMyLists(userId: string, options: { visibleTo?: Viewer } = {}) {
  const [found, order] = await Promise.all([
    db
      .select({
        id: lists.id,
        title: lists.title,
        description: lists.description,
        visibility: lists.visibility,
        isRanked: lists.isRanked,
        archivedAt: lists.archivedAt,
        position: lists.position,
        createdAt: lists.createdAt,
        updatedAt: lists.updatedAt,
      })
      .from(lists)
      .where(and(eq(lists.ownerId, userId), visibleTo(options.visibleTo ?? "owner"))),
    getListsOrder(userId),
  ]);
  const ordered = orderLists(found, order);
  const rows = [...ordered.filter((row) => row.archivedAt === null), ...ordered.filter((row) => row.archivedAt !== null)];
  const stats = await loadListStats(rows.map((row) => row.id));
  return rows.map((row) => {
    const types = stats.types.get(row.id) ?? [];
    return {
      ...row,
      countsLabel: stats.labels.get(row.id) ?? "Henüz boş",
      itemCount: stats.totals.get(row.id) ?? 0,
      types,
      covers: stats.covers.get(row.id) ?? [],
      /** Found on "Listelerim" by its name and description, and by the types it holds. */
      filterKey: { types: types.map((type) => type.slug), text: searchText([row.title, row.description]) } satisfies FilterKey,
    };
  });
}

export type ListSummary = Awaited<ReturnType<typeof listMyLists>>[number];

async function loadList(listId: string) {
  if (!isUuid(listId)) return null;
  const [list] = await db
    .select({
      id: lists.id,
      ownerId: lists.ownerId,
      ownerName: users.name,
      title: lists.title,
      description: lists.description,
      visibility: lists.visibility,
      isRanked: lists.isRanked,
      sort: lists.sort,
      layout: lists.layout,
      archivedAt: lists.archivedAt,
      removeWhenFinished: lists.removeWhenFinished,
      removeWatched: lists.removeWatched,
      updatedAt: lists.updatedAt,
    })
    .from(lists)
    .innerJoin(users, eq(users.id, lists.ownerId))
    .where(eq(lists.id, listId))
    .limit(1);
  return list ?? null;
}

/** Whether two people share a group (each is in the other's "kişilerim"). */
async function sharesGroup(userId: string, otherId: string): Promise<boolean> {
  const other = alias(groupMembers, "other_member");
  const [row] = await db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .innerJoin(other, eq(other.groupId, groupMembers.groupId))
    .where(and(eq(groupMembers.userId, userId), eq(other.userId, otherId)))
    .limit(1);
  return row !== undefined;
}

/** Who the viewer is to the list's owner. Whether they share a group is asked only when it matters (a "kişilerim" list). */
async function viewerOf(list: { ownerId: string; visibility: ListVisibility }, viewerId: string | null): Promise<Viewer> {
  if (viewerId === null) return "anyone";
  if (viewerId === list.ownerId) return "owner";
  return list.visibility === "contacts" && (await sharesGroup(viewerId, list.ownerId)) ? "contact" : "anyone";
}

/**
 * The list for its owner (editable) or, when the visibility lets them, for others; null otherwise. Items come in
 * the list's saved order, or in `sort` when a viewer picked another one. Only the owner learns what
 * of it they finished (`finish`): their marks, and the shared lists they finished an item in.
 */
export async function getListPage(viewerId: string | null, listId: string, options: { sort?: SortKey; layout?: ListLayout } = {}) {
  const list = await loadList(listId);
  if (!list || !canViewList(list.visibility, await viewerOf(list, viewerId))) return null;
  const isOwner = list.ownerId === viewerId;

  const [items, stats, shareTargets, savedLayout] = await Promise.all([
    db
      .select({
        id: listItems.id,
        note: listItems.note,
        addedAt: listItems.addedAt,
        media: {
          id: mediaItems.id,
          ...titleColumns,
          year: mediaItems.year,
          creators: mediaItems.creators,
          imageUrl: mediaItems.imageUrl,
          mediaType: mediaItems.mediaType,
          externalUrl: mediaItems.externalUrl,
          source: mediaItems.source,
          externalId: mediaItems.externalId,
        },
        type: { icon: mediaTypes.icon, label: mediaTypes.label },
      })
      .from(listItems)
      .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaItemId))
      .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
      .where(eq(listItems.listId, list.id))
      .orderBy(asc(listItems.position), asc(listItems.addedAt)),
    loadListStats([list.id]),
    isOwner && viewerId ? listShareTargets(viewerId) : Promise.resolve([]),
    !isOwner && viewerId ? loadLayoutChoice(viewerId, list.id) : Promise.resolve(null),
  ]);

  const mediaIds = items.map((item) => item.media.id);
  const [finishes, holding] = await Promise.all([
    // The owner's marks show on the rows; a signed-in visitor's own finishes only keep them out of "Bana bir şey seç".
    viewerId ? loadItemFinishes(viewerId, mediaIds) : new Map<string, ItemFinish>(),
    // A signed-in visitor sees which items they keep on their own lists ("Listeme ekle").
    !isOwner && viewerId ? loadListsHolding(viewerId, mediaIds) : new Map<string, string[]>(),
  ]);
  const sort = options.sort ?? list.sort;
  return {
    list,
    isOwner,
    sort,
    layout: layoutFor(list.layout, savedLayout, options.layout),
    items: sortRows(
      items.map((item) => ({ ...item, finish: (isOwner && finishes.get(item.media.id)) || null, onMyLists: holding.get(item.media.id) ?? [] })),
      sort,
      (item) => item,
    ),
    countsLabel: stats.labels.get(list.id) ?? "Henüz boş",
    /** The catalog items the viewer finished (the owner's marks, or a visitor's own). */
    viewerFinished: new Set(finishes.keys()),
    shareTargets,
    existing: describeExisting(items.map((item) => ({ ...item.media, href: `#item-${item.id}` }))),
  };
}

export type ListPageData = NonNullable<Awaited<ReturnType<typeof getListPage>>>;

/** A list's owner and layout, if this person may see it (null: missing, or not theirs to see). */
export async function listSeenBy(viewerId: string, listId: string) {
  const list = await loadList(listId);
  if (!list || !canViewList(list.visibility, await viewerOf(list, viewerId))) return null;
  return { ownerId: list.ownerId, layout: list.layout };
}

/** The layout a signed-in visitor keeps for someone else's list, if they picked one. */
async function loadLayoutChoice(userId: string, listId: string): Promise<ListLayout | null> {
  const [row] = await db
    .select({ layout: listLayoutChoices.layout })
    .from(listLayoutChoices)
    .where(and(eq(listLayoutChoices.userId, userId), eq(listLayoutChoices.listId, listId)))
    .limit(1);
  return row?.layout ?? null;
}

/** Progress rows in shared lists that count as finished for a person. */
const finishedInSharedLists = (userId: string) => and(eq(entryProgress.userId, userId), eq(entryProgress.status, "completed"));

/**
 * What of these catalog items a person finished: in their diary (an "İzledim" mark shows its latest day),
 * or in a shared list of a group they are in.
 */
async function loadItemFinishes(userId: string, mediaItemIds: string[]): Promise<Map<string, ItemFinish>> {
  if (mediaItemIds.length === 0) return new Map();
  const [diary, shared] = await Promise.all([
    db
      .select({ mediaItemId: diaryEntries.mediaItemId, day: sql<string | null>`max(${diaryEntries.watchedOn})` })
      .from(diaryEntries)
      .where(and(eq(diaryEntries.userId, userId), inArray(diaryEntries.mediaItemId, mediaItemIds)))
      .groupBy(diaryEntries.mediaItemId),
    db
      .select({
        mediaItemId: entries.mediaItemId,
        entryId: entries.id,
        challengeTitle: challenges.title,
        completedAt: entryProgress.completedAt,
        updatedAt: entryProgress.updatedAt,
      })
      .from(entryProgress)
      .innerJoin(entries, eq(entries.id, entryProgress.entryId))
      .innerJoin(challenges, eq(challenges.id, entries.challengeId))
      .innerJoin(groupMembers, and(eq(groupMembers.groupId, challenges.groupId), eq(groupMembers.userId, userId)))
      .where(and(finishedInSharedLists(userId), inArray(entries.mediaItemId, mediaItemIds))),
  ]);
  const marks = new Map(diary.map((row) => [row.mediaItemId, { finishedAt: row.day ? fromDayValue(row.day) : null }]));
  const result = new Map<string, ItemFinish>();
  for (const id of new Set(mediaItemIds)) {
    const finish = itemFinish(
      marks.get(id),
      shared
        .filter((row) => row.mediaItemId === id)
        .map((row) => ({ entryId: row.entryId, challengeTitle: row.challengeTitle, finishedAt: row.completedAt ?? row.updatedAt })),
    );
    if (finish) result.set(id, finish);
  }
  return result;
}

/** Which of these catalog items the person finished (in their diary, or in a shared list of a group they are in). */
export async function finishedAmong(userId: string, mediaItemIds: readonly string[]): Promise<Set<string>> {
  return new Set((await loadItemFinishes(userId, [...new Set(mediaItemIds)])).keys());
}

/** The media columns a shelf or a pick shows. */
const shelfMedia = {
  id: mediaItems.id,
  ...titleColumns,
  year: mediaItems.year,
  creators: mediaItems.creators,
  imageUrl: mediaItems.imageUrl,
  mediaType: mediaItems.mediaType,
};

/** Catalog items a person finished: in their diary, or completed in a shared list of a group they are in. */
async function finishedMediaIds(userId: string): Promise<string[]> {
  const [marks, shared] = await Promise.all([
    db.selectDistinct({ id: diaryEntries.mediaItemId }).from(diaryEntries).where(eq(diaryEntries.userId, userId)),
    db
      .select({ id: entries.mediaItemId })
      .from(entryProgress)
      .innerJoin(entries, eq(entries.id, entryProgress.entryId))
      .innerJoin(challenges, eq(challenges.id, entries.challengeId))
      .innerJoin(groupMembers, and(eq(groupMembers.groupId, challenges.groupId), eq(groupMembers.userId, userId)))
      .where(finishedInSharedLists(userId)),
  ]);
  return [...new Set([...marks, ...shared].map((row) => row.id))];
}

/** How many candidates the dialog gets to draw from (and turn its reel with). */
const PICK_POOL = 24;

/**
 * "Bana bir şey seç" across the lists: up to two dozen random items of the person's lists outside the
 * archive (of `mediaType`, when given), each catalog item once and none of them finished. `total`
 * counts them all, finished or not, so the dialog can tell "nothing here" from "all done"; `kinds` counts
 * the unfinished ones by type, so the dialog can ask which type first.
 */
export async function pickCandidates(
  userId: string,
  mediaType: string | null,
): Promise<{ total: number; candidates: PickCandidate[]; kinds: PickKind[] }> {
  const finished = await finishedMediaIds(userId);
  const scope = and(eq(lists.ownerId, userId), isNull(lists.archivedAt), mediaType ? eq(mediaItems.mediaType, mediaType) : undefined);
  const open = and(scope, finished.length > 0 ? notInArray(listItems.mediaItemId, finished) : undefined);
  const [[counted], rows, kinds] = await Promise.all([
    db
      .select({ total: countDistinct(listItems.mediaItemId) })
      .from(listItems)
      .innerJoin(lists, eq(lists.id, listItems.listId))
      .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaItemId))
      .where(scope),
    db
      .select({
        itemId: listItems.id,
        listId: lists.id,
        listTitle: lists.title,
        media: shelfMedia,
        type: { icon: mediaTypes.icon, label: mediaTypes.label },
        externalUrl: mediaItems.externalUrl,
      })
      .from(listItems)
      .innerJoin(lists, eq(lists.id, listItems.listId))
      .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaItemId))
      .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
      .where(open)
      .orderBy(sql`random()`)
      .limit(PICK_POOL * 3),
    db
      .select({ slug: mediaTypes.slug, label: mediaTypes.label, icon: mediaTypes.icon, count: countDistinct(listItems.mediaItemId) })
      .from(listItems)
      .innerJoin(lists, eq(lists.id, listItems.listId))
      .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaItemId))
      .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
      .where(open)
      .groupBy(mediaTypes.slug, mediaTypes.label, mediaTypes.icon),
  ]);
  const seen = new Set<string>();
  const candidates: PickCandidate[] = [];
  for (const row of rows) {
    if (seen.has(row.media.id) || candidates.length >= PICK_POOL) continue;
    seen.add(row.media.id);
    candidates.push({
      key: row.itemId,
      media: row.media,
      type: row.type,
      open: { href: `/lists/${row.listId}#item-${row.itemId}`, label: "Listede göster" },
      listTitle: row.listTitle,
      externalUrl: row.externalUrl,
    });
  }
  return {
    total: Number(counted?.total ?? 0),
    candidates,
    kinds: sortKinds(kinds.map((kind) => ({ ...kind, count: Number(kind.count) }))),
  };
}

/** A finished item on a shelf (a profile, the account archive), and where it was finished. */
export type FinishedRow = {
  mediaItemId: string;
  /** Null for a mark whose date isn't known (finished elsewhere). */
  finishedAt: Date | null;
  media: {
    id: string;
    title: string;
    originalTitle: string | null;
    internationalTitle: string | null;
    seasonNumber: number | null;
    year: number | null;
    creators: string[];
    imageUrl: string | null;
    mediaType: string;
  };
  type: { icon: string; label: string };
  /** An item of a shared list, or a diary row: marked on a personal list (null once deleted) or logged directly ("Günlük"). */
  source: { kind: "shared"; entryId: string; title: string } | { kind: "list"; listId: string | null; title: string | null };
};

/**
 * Everything a person finished, one row per catalog item at its latest finish, newest first: what
 * they finished in shared lists and what is in their diary (marked on personal lists, or logged
 * directly). `groupIds`: the groups whose shared lists count ("all" for the site admin);
 * `viewer`: who is looking, for which diary rows count (`entryIsVisible`).
 */
export async function loadFinishedShelf(
  personId: string,
  scope: { groupIds: readonly string[] | "all"; viewer: Viewer },
): Promise<FinishedRow[]> {
  const noGroups = scope.groupIds !== "all" && scope.groupIds.length === 0;
  const [shared, marks] = await Promise.all([
    noGroups
      ? Promise.resolve([])
      : db
          .select({
            media: shelfMedia,
            type: { icon: mediaTypes.icon, label: mediaTypes.label },
            entryId: entries.id,
            challengeTitle: challenges.title,
            completedAt: entryProgress.completedAt,
            updatedAt: entryProgress.updatedAt,
          })
          .from(entryProgress)
          .innerJoin(entries, eq(entries.id, entryProgress.entryId))
          .innerJoin(challenges, eq(challenges.id, entries.challengeId))
          .innerJoin(mediaItems, eq(mediaItems.id, entries.mediaItemId))
          .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
          .where(and(finishedInSharedLists(personId), scope.groupIds === "all" ? undefined : inArray(challenges.groupId, [...scope.groupIds]))),
    db
      .select({
        media: shelfMedia,
        type: { icon: mediaTypes.icon, label: mediaTypes.label },
        day: diaryEntries.watchedOn,
        listId: lists.id,
        listTitle: lists.title,
        visibility: lists.visibility,
        isPrivate: diaryEntries.isPrivate,
      })
      .from(diaryEntries)
      .innerJoin(mediaItems, eq(mediaItems.id, diaryEntries.mediaItemId))
      .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
      .leftJoin(lists, eq(lists.id, diaryEntries.listId))
      .where(eq(diaryEntries.userId, personId)),
  ]);
  return latestFinishes<FinishedRow>([
    ...shared.map((row) => ({
      mediaItemId: row.media.id,
      finishedAt: row.completedAt ?? row.updatedAt,
      media: row.media,
      type: row.type,
      source: { kind: "shared" as const, entryId: row.entryId, title: row.challengeTitle },
    })),
    ...marks
      .filter((row) => entryIsVisible(scope.viewer, { listId: row.listId, listVisibility: row.visibility, isPrivate: row.isPrivate }))
      .map((row) => ({
        mediaItemId: row.media.id,
        finishedAt: row.day ? fromDayValue(row.day) : null,
        media: row.media,
        type: row.type,
        source: { kind: "list" as const, listId: row.listId, title: row.listTitle ?? "Günlük" },
      })),
  ]);
}

/**
 * Shared lists the user can add to (active participant, active list): "Ortak listeye öner". `boxesOnly`:
 * only the boxes ("Öneri kutusu"), which "Listeme ekle" offers wherever an item shows ("Öner").
 */
async function listShareTargets(userId: string, boxesOnly = false) {
  return db
    .select({ id: challenges.id, title: challenges.title, groupName: groups.name, mediaTypes: challenges.mediaTypes })
    .from(challengeParticipants)
    .innerJoin(challenges, eq(challenges.id, challengeParticipants.challengeId))
    .innerJoin(groups, eq(groups.id, challenges.groupId))
    .where(
      and(
        eq(challengeParticipants.userId, userId),
        eq(challengeParticipants.isActive, true),
        eq(challenges.status, "active"),
        boxesOnly ? inArray(challenges.strategy, ROUNDLESS_KEYS) : undefined,
      ),
    )
    .orderBy(asc(groups.name), asc(challenges.title));
}

/**
 * "Listeme ekle": the person's lists outside the archive, in their order, and which of them hold
 * the catalog item already (a list holds an item at most once); archived ones are only counted.
 * Also the boxes ("Öneri kutusu") the person takes part in, for "Öner".
 */
export async function listAddTargets(userId: string, mediaItemId: string) {
  const [rows, order, boxes] = await Promise.all([
    db
      .select({
        id: lists.id,
        title: lists.title,
        archivedAt: lists.archivedAt,
        position: lists.position,
        createdAt: lists.createdAt,
        updatedAt: lists.updatedAt,
        itemId: listItems.id,
      })
      .from(lists)
      .leftJoin(listItems, and(eq(listItems.listId, lists.id), eq(listItems.mediaItemId, mediaItemId)))
      .where(eq(lists.ownerId, userId)),
    getListsOrder(userId),
    listShareTargets(userId, true),
  ]);
  // In the order of "Listelerim"; the boxes the person takes part in follow ("Öner").
  return {
    ...addTargetsOf(orderLists(rows, order).map((row) => ({ id: row.id, title: row.title, archived: row.archivedAt !== null, itemId: row.itemId }))),
    boxes,
  };
}

/**
 * Which of these catalog items the person keeps on their lists outside the archive, and on which (titles,
 * newest change first): the mark on "Listeme ekle". One query for a page's items, merged here.
 */
export async function loadListsHolding(userId: string, mediaItemIds: readonly string[]): Promise<Map<string, string[]>> {
  const ids = [...new Set(mediaItemIds)];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ mediaItemId: listItems.mediaItemId, title: lists.title })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .where(and(eq(lists.ownerId, userId), isNull(lists.archivedAt), inArray(listItems.mediaItemId, ids)))
    .orderBy(desc(lists.updatedAt), asc(lists.title));
  const holding = new Map<string, string[]>();
  for (const row of rows) holding.set(row.mediaItemId, [...(holding.get(row.mediaItemId) ?? []), row.title]);
  return holding;
}

/** Items from the user's own lists, newest lists first, each media item once ("Listelerimden"). */
export async function listMyPicks(userId: string, allowedTypes: string[]): Promise<CatalogPick[]> {
  if (allowedTypes.length === 0) return [];
  const rows = await db
    .select({
      mediaItemId: mediaItems.id,
      mediaType: mediaItems.mediaType,
      ...titleColumns,
      year: mediaItems.year,
      creators: mediaItems.creators,
      imageUrl: mediaItems.imageUrl,
      icon: mediaTypes.icon,
      listTitle: lists.title,
    })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaItemId))
    .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
    .where(and(eq(lists.ownerId, userId), inArray(mediaItems.mediaType, allowedTypes)))
    .orderBy(desc(lists.updatedAt), asc(listItems.position))
    .limit(300);

  const byItem = new Map<string, CatalogPick>();
  for (const row of rows) {
    if (!byItem.has(row.mediaItemId)) byItem.set(row.mediaItemId, row);
  }
  return [...byItem.values()];
}

/** What a link preview may show: only public lists. */
export async function getPublicListPreview(listId: string) {
  const list = await loadList(listId);
  if (!list || list.visibility !== "public") return null;
  const stats = await loadListStats([list.id]);
  return {
    title: list.title,
    description: list.description,
    ownerName: list.ownerName,
    isRanked: list.isRanked,
    countsLabel: stats.labels.get(list.id) ?? "Henüz boş",
    covers: stats.covers.get(list.id) ?? [],
  };
}

/** Title for the browser tab: for whoever may see the list (`canViewList`). */
export async function getListTitle(viewerId: string | null, listId: string) {
  const list = await loadList(listId);
  return list && canViewList(list.visibility, await viewerOf(list, viewerId)) ? list.title : null;
}
