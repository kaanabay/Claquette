import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { syncAll } from "@/modules/connections/service";
import { sendDailyReminders } from "@/modules/push/reminders";

// Vercel Cron calls this once a day (vercel.json) with "Authorization: Bearer <CRON_SECRET>". Without
// the secret set, nobody can run it. First the connections bring what people logged elsewhere (within
// 40 seconds; the rest wait for the app to be opened), then the reminders speak of the day.
export const maxDuration = 60;
function isCron(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authorization) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`));
}

export async function GET(request: NextRequest) {
  if (!isCron(request.headers.get("authorization"))) return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  const connections = await syncAll(40_000);
  const result = await sendDailyReminders();
  return NextResponse.json({ ...result, connections }, { headers: { "Cache-Control": "no-store" } });
}
