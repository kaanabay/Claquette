import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { challenges, diaryEntries, entries, groupMembers, groups, listItems, lists, mediaItems, mediaTypes, workflowStates } from "@/db/schema";
import { isUuid } from "@/lib/utils";
import { isSiteAdmin } from "@/modules/admin/access";
import { loadDiary } from "@/modules/diary/queries";
import { titleColumns } from "@/modules/media/columns";

/**
 * A catalog item's own page (`/items/<id>`): what it is, and what the viewer has of it: their diary rows (a shared
 * list's finish of theirs too), their lists holding it, and the shared lists of their groups that have it.
 * An item found through a search (TMDB, books, music) opens to anyone signed in; one typed in by hand is
 * someone's own words, so it opens only to whoever meets it where they may look. Null otherwise: it looks missing.
 */
export async function getItemPage(viewerId: string, itemId: string) {
  if (!isUuid(itemId)) return null;
  const [media] = await db
    .select({
      id: mediaItems.id,
      ...titleColumns,
      mediaType: mediaItems.mediaType,
      year: mediaItems.year,
      creators: mediaItems.creators,
      description: mediaItems.description,
      imageUrl: mediaItems.imageUrl,
      source: mediaItems.source,
      externalId: mediaItems.externalId,
      externalUrl: mediaItems.externalUrl,
      metadata: mediaItems.metadata,
      createdBy: mediaItems.createdBy,
      type: { label: mediaTypes.label, icon: mediaTypes.icon, creatorLabel: mediaTypes.creatorLabel },
    })
    .from(mediaItems)
    .innerJoin(mediaTypes, eq(mediaTypes.slug, mediaItems.mediaType))
    .where(eq(mediaItems.id, itemId))
    .limit(1);
  if (!media) return null;

  const memberships = await db.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, viewerId));
  const groupIds = memberships.map((membership) => membership.id);
  const [diary, myLists, shared] = await Promise.all([
    loadDiary(viewerId, { groupIds, viewer: "owner", mediaItemId: media.id }),
    db
      .select({ id: lists.id, title: lists.title, itemId: listItems.id, archived: sql<boolean>`${lists.archivedAt} is not null` })
      .from(listItems)
      .innerJoin(lists, eq(lists.id, listItems.listId))
      .where(and(eq(lists.ownerId, viewerId), eq(listItems.mediaItemId, media.id)))
      .orderBy(sql`${lists.archivedAt} nulls first`, desc(lists.updatedAt), asc(lists.title)),
    groupIds.length === 0
      ? Promise.resolve([])
      : db
          .select({
            entryId: entries.id,
            challengeId: challenges.id,
            challengeTitle: challenges.title,
            groupName: groups.name,
            state: workflowStates.label,
          })
          .from(entries)
          .innerJoin(challenges, eq(challenges.id, entries.challengeId))
          .innerJoin(groups, eq(groups.id, challenges.groupId))
          .innerJoin(workflowStates, eq(workflowStates.id, entries.stateId))
          .where(and(eq(entries.mediaItemId, media.id), inArray(challenges.groupId, groupIds)))
          .orderBy(desc(entries.createdAt)),
  ]);

  const met = media.createdBy === viewerId || diary.length > 0 || myLists.length > 0 || shared.length > 0;
  if (media.source === "manual" && !met && !(await isSiteAdmin(viewerId)) && !(await shownToViewer(viewerId, media.id))) return null;

  return {
    media,
    diary,
    lists: myLists,
    shared,
    // "Listeme ekle" marks what the viewer's lists (archived ones left out) hold, as everywhere.
    holding: myLists.filter((list) => !list.archived).map((list) => list.title),
  };
}

export type ItemPageData = NonNullable<Awaited<ReturnType<typeof getItemPage>>>;

/**
 * Whether the viewer may meet the item through someone else: on a list open to them (a public one, or a "Kişilerim"
 * one of a person in their groups), or on the diary of a person in their groups, on no list and not kept private
 * (`entryIsVisible`).
 */
async function shownToViewer(viewerId: string, mediaItemId: string): Promise<boolean> {
  const [onList, inDiary] = await Promise.all([onListOpenTo(viewerId, mediaItemId), inDiaryOpenTo(viewerId, mediaItemId)]);
  return onList || inDiary;
}

async function onListOpenTo(viewerId: string, mediaItemId: string): Promise<boolean> {
  const viewerGroups = alias(groupMembers, "viewer_groups");
  const [row] = await db
    .select({ id: lists.id })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .leftJoin(groupMembers, and(eq(lists.visibility, "contacts"), eq(groupMembers.userId, lists.ownerId)))
    .leftJoin(viewerGroups, and(eq(viewerGroups.groupId, groupMembers.groupId), eq(viewerGroups.userId, viewerId)))
    .where(
      and(
        eq(listItems.mediaItemId, mediaItemId),
        sql`(${lists.visibility} = 'public' or (${lists.visibility} = 'contacts' and ${viewerGroups.userId} is not null))`,
      ),
    )
    .limit(1);
  return row !== undefined;
}

async function inDiaryOpenTo(viewerId: string, mediaItemId: string): Promise<boolean> {
  const viewerGroups = alias(groupMembers, "viewer_groups");
  const [row] = await db
    .select({ id: diaryEntries.id })
    .from(diaryEntries)
    .innerJoin(groupMembers, eq(groupMembers.userId, diaryEntries.userId))
    .innerJoin(viewerGroups, and(eq(viewerGroups.groupId, groupMembers.groupId), eq(viewerGroups.userId, viewerId)))
    .where(and(eq(diaryEntries.mediaItemId, mediaItemId), isNull(diaryEntries.listId), eq(diaryEntries.isPrivate, false)))
    .limit(1);
  return row !== undefined;
}
