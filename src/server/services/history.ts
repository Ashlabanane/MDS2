import { and, desc, eq, lt } from "drizzle-orm";
import type { ActivityEntry, StockMovement } from "@/lib/types";
import type { Executor } from "../db";
import { activityLog, stockMovements } from "../db/schema";
import { clean } from "../http";

type Page = { limit?: number; before?: string; productId?: string; referenceId?: string };

export async function listStockMovements(db: Executor, page: Page = {}): Promise<StockMovement[]> {
  const filters = [];
  if (page.before) filters.push(lt(stockMovements.createdAt, new Date(page.before)));
  if (page.productId) filters.push(eq(stockMovements.productId, page.productId));
  if (page.referenceId) filters.push(eq(stockMovements.referenceId, page.referenceId));
  const rows = await db
    .select()
    .from(stockMovements)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(stockMovements.createdAt))
    .limit(Math.min(page.limit ?? 100, 1000));
  return rows.map(({ userId: _u, ...r }) => clean(r) as unknown as StockMovement);
}

export async function listActivity(db: Executor, page: Page = {}): Promise<ActivityEntry[]> {
  const filters = [];
  if (page.before) filters.push(lt(activityLog.createdAt, new Date(page.before)));
  if (page.productId) filters.push(eq(activityLog.entityId, page.productId));
  const rows = await db
    .select()
    .from(activityLog)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(activityLog.createdAt))
    .limit(Math.min(page.limit ?? 100, 1000));
  return rows.map(({ userId: _u, ...r }) => clean(r) as unknown as ActivityEntry);
}
