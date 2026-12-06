import type { Executor } from "../db";
import { activityLog } from "../db/schema";
import type { Actor } from "../http";

export type ActivityType =
  | "product_created"
  | "product_updated"
  | "product_deleted"
  | "price_update"
  | "dlc_update"
  | "location_update"
  | "order_status"
  | "order_archived"
  | "reception"
  | "document"
  | "settings"
  | "user"
  | "stock_update";

export async function logActivity(
  db: Executor,
  actor: Actor,
  entry: { type: ActivityType; entityType?: string; entityId?: string; details: string },
) {
  await db.insert(activityLog).values({
    type: entry.type,
    entityType: entry.entityType,
    entityId: entry.entityId,
    details: entry.details,
    userId: actor.userId,
    userName: actor.name,
  });
}
