import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/modules/auth/session";
import { fileSlug } from "@/modules/exports/document";
import { STORY_CARD_SIZE, StoryCard } from "@/modules/story/components/story-card";
import { getStory } from "@/modules/story/queries";
import { openStoryYear, storyToday } from "@/modules/story/today";

/** "Görseli indir" at the story's end: the viewer's own year as one tall picture (a phone's story), while the story is open. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return new Response("Oturum gerekli.", { status: 401 });
  const year = openStoryYear();
  const view = year ? await getStory(user.id, year, storyToday()) : null;
  if (!year || !view?.personal) return new Response("Bulunamadı.", { status: 404 });
  const name = ["claquette", year, "hikaye", fileSlug(user.username ?? user.name)].join("-");
  return new ImageResponse(<StoryCard view={view} host={request.nextUrl.host} />, {
    ...STORY_CARD_SIZE,
    headers: {
      "Content-Disposition": `attachment; filename="${name}.png"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
