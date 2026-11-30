import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { addToCart } from "@/server/services/orders";

const schema = z.object({ productId: z.string(), quantity: z.number().min(0), orderAsUnits: z.boolean() });

export const POST = handler("staff", async ({ req, db, actor }) => ({ order: await addToCart(db, actor, await readBody(req, schema)) }));
