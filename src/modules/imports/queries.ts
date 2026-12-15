import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { imports } from "@/db/schema";
import type { ImportSource } from "./domain";

export type ImportRun = {
  id: string;
  source: ImportSource;
  status: "running" | "done" | "undone";
  added: number;
  updated: number;
  listItems: number;
  createdAt: Date;
};

/** The person's imports, newest first (the last ten). */
export async function getImportRuns(userId: string): Promise<ImportRun[]> {
  return db
    .select({
      id: imports.id,
      source: imports.source,
      status: imports.status,
      added: imports.added,
      updated: imports.updated,
      listItems: imports.listItems,
      createdAt: imports.createdAt,
    })
    .from(imports)
    .where(eq(imports.userId, userId))
    .orderBy(desc(imports.createdAt))
    .limit(10);
}
