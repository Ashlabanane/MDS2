import { openDatabase, type Db } from "@/server/db";
import { NotificationBuffer } from "@/server/services/notifications";
import type { Actor } from "@/server/http";

export const patron: Actor = { userId: "u-patron", name: "Arul", role: "Patron" };
export const depot: Actor = { userId: "u-depot", name: "Dépôt", role: "Dépôt" };

export async function createTestDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const handle = await openDatabase({ url: "", dataDir: "memory://" });
  return { db: handle.db, close: handle.close };
}

export const buffer = () => new NotificationBuffer();
