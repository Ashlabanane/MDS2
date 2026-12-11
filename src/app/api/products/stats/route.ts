import { handler } from "@/server/http";
import { productStats } from "@/server/services/products";

export const GET = handler("staff", async ({ db }) => productStats(db));
