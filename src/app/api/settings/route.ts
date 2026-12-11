import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { getSettings, updateSettings } from "@/server/services/settings";
import { logActivity } from "@/server/services/activity";
import { isEmailConfigured } from "@/server/services/notifications";
import type { AppSettings } from "@/lib/types";

export const GET = handler("any", async ({ db }) => ({ settings: await getSettings(db), emailConfigured: isEmailConfigured() }));

const tva = z.enum(["5.5", "10", "20"]);
const schema = z
  .object({
    company: z.record(z.string(), z.string()).optional(),
    vatRates: z.array(tva).min(1, "Gardez au moins un taux de TVA.").optional(),
    defaultVatRate: tva.optional(),
    lowStockThreshold: z.number().min(0).optional(),
    dlcWarningDays: z.number().int().min(0).optional(),
    dlcCriticalDays: z.number().int().min(0).optional(),
    lowMarginThreshold: z.number().optional(),
    inactiveAfterDays: z.number().int().min(1).optional(),
    archiveAfterDays: z.number().int().min(0).optional(),
    palletMaxWeightKg: z.number().min(1).optional(),
    caucriClientId: z.string().optional(),
    invoice: z.record(z.string(), z.unknown()).optional(),
    notifications: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const PUT = handler(["Patron"], async ({ req, db, actor }) => {
  const patch = (await readBody(req, schema)) as Partial<AppSettings>;
  const settings = await updateSettings(db, patch);
  await logActivity(db, actor, { type: "settings", details: "Paramètres modifiés." });
  return { settings, emailConfigured: isEmailConfigured() };
});
