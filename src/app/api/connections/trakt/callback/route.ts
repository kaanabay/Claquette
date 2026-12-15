import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/modules/auth/session";
import { isVerifier } from "@/modules/connections/pkce";
import { connectTrakt } from "@/modules/connections/service";
import { TRAKT_STATE_COOKIE, TRAKT_STATE_PATH } from "@/modules/connections/trakt-api";

// Trakt sends the person back here (the redirect address registered on Trakt): with a code when they allowed
// Claquette, with an error when they didn't. The `state` must be the one ../start left in the cookie, for the
// same person; the code turns into tokens with the cookie's PKCE verifier. The connections page then says how it
// went (`?trakt=`).

const savedSchema = z.object({
  state: z.string().min(20),
  verifier: z.string().refine(isVerifier),
  media: z.array(z.enum(["movie", "tv"])).min(1),
  user: z.string().min(1),
});

function readSaved(value: string | undefined) {
  if (!value) return null;
  try {
    const parsed = savedSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/sign-in?next=/connections", request.url));
  const back = (outcome: string) => {
    const response = NextResponse.redirect(new URL(`/connections?trakt=${outcome}`, request.url));
    response.cookies.set(TRAKT_STATE_COOKIE, "", { path: TRAKT_STATE_PATH, maxAge: 0 });
    return response;
  };
  const params = request.nextUrl.searchParams;
  const saved = readSaved(request.cookies.get(TRAKT_STATE_COOKIE)?.value);
  if (!saved || saved.user !== user.id || params.get("state") !== saved.state) return back("failed");
  if (params.get("error")) return back("denied");
  const code = params.get("code");
  if (!code) return back("failed");
  try {
    return back(await connectTrakt(user.id, code.slice(0, 500), saved.verifier, saved.media));
  } catch (error) {
    console.warn("[connections] trakt connect failed:", error);
    return back("failed");
  }
}
