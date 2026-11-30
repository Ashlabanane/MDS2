import { eq } from "drizzle-orm";
import { withDefaults } from "@/lib/defaults";
import type { AppSettings } from "@/lib/types";
import type { Executor } from "../db";
import { settings } from "../db/schema";

let cache: { value: AppSettings; at: number } | undefined;
const TTL_MS = 5_000;

export async function getSettings(db: Executor): Promise<AppSettings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const rows = await db.select().from(settings).where(eq(settings.id, "app"));
  const value = withDefaults(rows[0]?.data);
  cache = { value, at: Date.now() };
  return value;
}

export async function updateSettings(db: Executor, patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings(db);
  const merged = withDefaults({
    ...current,
    ...patch,
    company: { ...current.company, ...(patch.company ?? {}) },
    invoice: { ...current.invoice, ...(patch.invoice ?? {}) },
    notifications: { ...current.notifications, ...(patch.notifications ?? {}) },
  } as AppSettings);
  if (!merged.vatRates.includes(merged.defaultVatRate)) merged.defaultVatRate = merged.vatRates[0] ?? "20";
  await db
    .insert(settings)
    .values({ id: "app", data: merged })
    .onConflictDoUpdate({ target: settings.id, set: { data: merged, updatedAt: new Date() } });
  cache = undefined;
  return merged;
}

export function invalidateSettingsCache() {
  cache = undefined;
}
