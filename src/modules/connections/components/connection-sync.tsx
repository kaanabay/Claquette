"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "@/components/ui/toaster";

const LAST_ASKED = "claquette:connections-synced";
const EVERY_MS = 15 * 60 * 1000;

/**
 * Opening the app asks the person's connections for what they logged elsewhere (the server asks each at
 * most every 15 minutes; this tab asks it at most as often). What came is announced and the page refreshed.
 */
export function ConnectionSync() {
  const router = useRouter();
  useEffect(() => {
    // Once per tab per 15 minutes: the layout stays mounted, but a full load runs this again.
    const last = Number(sessionStorage.getItem(LAST_ASKED) ?? 0);
    if (Date.now() - last < EVERY_MS) return;
    sessionStorage.setItem(LAST_ASKED, String(Date.now()));
    void fetch("/api/connections/sync", { method: "POST" })
      .then((response) => (response.ok ? (response.json() as Promise<{ notice: string | null }>) : null))
      .then((result) => {
        if (!result?.notice) return;
        toast(result.notice, { action: { label: "Günlüğe git", onClick: () => router.push("/diary") } });
        router.refresh();
      })
      .catch(() => {});
  }, [router]);
  return null;
}
