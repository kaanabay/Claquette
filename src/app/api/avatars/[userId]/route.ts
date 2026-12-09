import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/modules/auth/session";
import { loadAvatar } from "@/modules/people/queries";

// A profile photo, for whoever may see the person's profile; anyone else gets a 404, as if there were none.
// The address carries the photo's version (`?v=`), so the browser keeps each one for good and asks again
// only after a new upload.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Oturum gerekli." }, { status: 401 });
  const { userId } = await params;
  const avatar = await loadAvatar(user.id, userId);
  if (!avatar) return NextResponse.json({ error: "Fotoğraf yok." }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return new Response(new Uint8Array(avatar.image), {
    headers: {
      "Content-Type": avatar.contentType,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
