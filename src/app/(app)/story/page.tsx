import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/modules/auth/session";
import { StoryPlayer } from "@/modules/story/components/story-player";
import { getStory } from "@/modules/story/queries";
import { openStoryYear, storyToday } from "@/modules/story/today";

export const metadata: Metadata = { title: "Yılın hikâyesi" };

export default function StoryPage() {
  return (
    <Suspense fallback={<div className="fixed inset-0 z-50 bg-stone-950" />}>
      <Story />
    </Suspense>
  );
}

/**
 * The viewer's story of the year, open from 30 December to 15 January (`storyYear`). The rest of the year
 * there is no such page: it looks missing, and nothing tells of it ahead of time.
 */
async function Story() {
  const user = await requireUser();
  const year = openStoryYear();
  if (!year) notFound();
  const view = await getStory(user.id, year, storyToday());
  if (!view) notFound();
  return <StoryPlayer view={view} yearHref={`/people/${user.id}/year/${year}`} imageHref={view.personal ? "/story/image" : null} />;
}
