import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { imports } from "@/db/schema";
import type { ImportSource } from "./domain";

export type ImportRun = {
  id: string;
  source: ImportSource;
  /** Written by a connection on its own (Bağlantılar), not from a file. */
  automatic: boolean;
  status: "running" | "done" | "undone";
  added: number;
  updated: number;
  listItems: number;
  createdAt: Date;
};

/** The person's imports from files, or (`automatic`) their connections' syncs: newest first, the last ten. */
export async function getImportRuns(userId: string, automatic = false): Promise<ImportRun[]> {
  return db
    .select({
      id: imports.id,
      source: imports.source,
      automatic: imports.automatic,
      status: imports.status,
      added: imports.added,
      updated: imports.updated,
      listItems: imports.listItems,
      createdAt: imports.createdAt,
    })
    .from(imports)
    .where(and(eq(imports.userId, userId), eq(imports.automatic, automatic)))
    .orderBy(desc(imports.createdAt))
    .limit(10);
}
