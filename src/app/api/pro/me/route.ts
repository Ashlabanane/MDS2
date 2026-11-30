import { handler } from "@/server/http";
import { proClientId } from "@/server/services/pro";
import { getClient } from "@/server/services/clients";
import { getSettings } from "@/server/services/settings";

export const GET = handler("pro", async ({ req, db, session }) => {
  const client = await getClient(db, proClientId(session!, req));
  const { customPrices: _p, proAccessCode: _c, availableProductIds: _a, ...publicClient } = client;
  const settings = await getSettings(db);
  return { client: publicClient, company: settings.company, invoice: settings.invoice };
});
