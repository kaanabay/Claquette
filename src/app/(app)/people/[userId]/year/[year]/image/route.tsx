import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/modules/auth/session";
import { todayIn } from "@/modules/challenges/domain/cadence";
import { YEAR_CARD_SIZE, YearCard } from "@/modules/diary/components/year-card";
import { parseYear } from "@/modules/diary/year";
import { fileSlug } from "@/modules/exports/document";
import { listMediaTypes } from "@/modules/media/service";
import { getYearInReview } from "@/modules/people/queries";

/** "Görsel olarak indir": the year page as one PNG, with what the viewer sees there. */
export async function GET(request: NextRequest, ctx: RouteContext<"/people/[userId]/year/[year]/image">) {
  const { userId, year: raw } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return new Response("Oturum gerekli.", { status: 401 });
  const year = parseYear(raw, todayIn("Europe/Istanbul").slice(0, 4));
  // ?type= as on the page: the picture of one media type's year.
  const wanted = request.nextUrl.searchParams.get("type");
  const picked = wanted ? ((await listMediaTypes()).find((type) => type.slug === wanted) ?? null) : null;
  const data = year ? await getYearInReview(user.id, userId, year, picked?.slug ?? null) : null;
  if (!year || !data?.summary) return new Response("Bulunamadı.", { status: 404 });
  const name = ["claquette", year, "ozeti", picked ? fileSlug(picked.label) : null, fileSlug(data.person.username ?? data.person.name)]
    .filter(Boolean)
    .join("-");
  const card = <YearCard name={data.person.name} typeLabel={picked?.label ?? null} summary={data.summary} host={request.nextUrl.host} />;
  return new ImageResponse(card, {
    ...YEAR_CARD_SIZE,
    headers: {
      "Content-Disposition": `attachment; filename="${name}.png"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
