import { NextResponse } from "next/server";
import { getCurrentUser } from "@/modules/auth/session";
import { syncNotice } from "@/modules/connections/domain";
import { syncDue } from "@/modules/connections/service";

// Opening the app posts here (ConnectionSync): each of the person's connections not asked in the last 15
// minutes brings what they logged on that site. The answer is a sentence to announce, when something came.
export async function POST() {
  const user = await getCurrentUser();
  // Signed out: nothing to ask, and no error for the browser to log.
  if (!user) return NextResponse.json({ notice: null }, { headers: { "Cache-Control": "no-store" } });
  const results = await syncDue(user.id);
  const notice = results.map((result) => syncNotice(result.provider, result)).filter(Boolean).join(" ");
  return NextResponse.json({ notice: notice || null }, { headers: { "Cache-Control": "no-store" } });
}
