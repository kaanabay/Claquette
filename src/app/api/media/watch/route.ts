import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/utils";
import { getCurrentUser } from "@/modules/auth/session";
import { COUNTRY_HEADER, getWatchInfo } from "@/modules/watch/queries";

// "Nerede izlenir?" from a list row: asked when its dialog opens, so list pages load nothing for it.
// The country comes from the account, else from Vercel's header for this request (not stored).
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Oturum gerekli." }, { status: 401 });
  const media = request.nextUrl.searchParams.get("media") ?? "";
  if (!isUuid(media)) return NextResponse.json({ error: "Öge bulunamadı." }, { status: 400 });
  const info = await getWatchInfo(user.id, media, request.headers.get(COUNTRY_HEADER));
  if (!info) return NextResponse.json({ error: "Bu öge için bilgi yok." }, { status: 404 });
  return NextResponse.json(info, { headers: { "Cache-Control": "private, no-store" } });
}
