import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { connections } from "@/db/schema";
import type { Provider } from "./domain";

/** A connection as its page shows it (never its tokens). */
export type ConnectionView = {
  provider: Provider;
  handle: string;
  mediaTypes: string[];
  isPrivate: boolean;
  since: Date;
  syncedAt: Date | null;
  error: string | null;
  /** Titles a sync held back: Claquette has other values for them. */
  pending: number;
};

export async function getConnections(userId: string): Promise<Map<Provider, ConnectionView>> {
  const rows = await db
    .select({
      provider: connections.provider,
      handle: connections.handle,
      mediaTypes: connections.mediaTypes,
      isPrivate: connections.isPrivate,
      since: connections.since,
      syncedAt: connections.syncedAt,
      error: connections.error,
      pending: connections.pending,
    })
    .from(connections)
    .where(eq(connections.userId, userId));
  return new Map(rows.map((row) => [row.provider, { ...row, pending: row.pending.length }]));
}
