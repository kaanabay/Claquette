import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { sendDailyReminders } from "@/modules/push/reminders";

// Vercel Cron calls this once a day (vercel.json) with "Authorization: Bearer <CRON_SECRET>". Without
// the secret set, nobody can run it.
function isCron(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authorization) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`));
}

export async function GET(request: NextRequest) {
  if (!isCron(request.headers.get("authorization"))) return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  const result = await sendDailyReminders();
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
