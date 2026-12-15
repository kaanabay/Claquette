import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/modules/auth/session";
import { challengeOf, newVerifier } from "@/modules/connections/pkce";
import { readMedia } from "@/modules/connections/trakt";
import { TRAKT_STATE_COOKIE, TRAKT_STATE_PATH, traktAuthorizeUrl, traktConfigured } from "@/modules/connections/trakt-api";

// "Trakt'a bağlan" (the connections page's form): sends the person to Trakt's page to allow Claquette.
// A one-time `state`, the PKCE verifier (Trakt's page gets only its hash), what they chose (films, series) and
// who they are wait in a short httpOnly cookie until Trakt sends them back (../callback).
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/sign-in?next=/connections", request.url));
  const back = (outcome: string) => NextResponse.redirect(new URL(`/connections?trakt=${outcome}`, request.url));
  if (!traktConfigured()) return back("off");
  const media = readMedia(request.nextUrl.searchParams.getAll("media"));
  if (!media) return back("none");
  const state = randomBytes(24).toString("base64url");
  const verifier = newVerifier();
  const response = NextResponse.redirect(traktAuthorizeUrl(state, challengeOf(verifier)));
  response.cookies.set(TRAKT_STATE_COOKIE, JSON.stringify({ state, verifier, media, user: user.id }), {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: TRAKT_STATE_PATH,
    maxAge: 10 * 60,
  });
  return response;
}
