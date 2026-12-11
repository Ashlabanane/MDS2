import { handler } from "@/server/http";
import { validateReceptionPrices } from "@/server/services/receptions";

export const POST = handler<{ id: string }>("staff", async ({ db, actor, notify, params }) => validateReceptionPrices(db, actor, params.id, notify));
