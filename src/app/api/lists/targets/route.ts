import { NextResponse, type NextRequest } from "next/server";
import { isUuid } from "@/lib/utils";
import { getCurrentUser } from "@/modules/auth/session";
import { listAddTargets } from "@/modules/lists/queries";

// "Listeme ekle": the viewer's lists outside the archive, and which of them hold the item (`?media=`)
// already. The menu asks each time it opens, so what it shows is never stale.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Oturum gerekli." }, { status: 401 });
  const media = request.nextUrl.searchParams.get("media") ?? "";
  if (!isUuid(media)) return NextResponse.json({ error: "Öge bulunamadı." }, { status: 400 });
  return NextResponse.json(await listAddTargets(user.id, media), { headers: { "Cache-Control": "no-store" } });
}
