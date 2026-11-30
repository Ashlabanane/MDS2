import { z } from "zod";
import { handler, readBody } from "@/server/http";
import { storeDataUrlImage } from "@/server/services/images";

const schema = z.object({ dataUrl: z.string().startsWith("data:") });

export const POST = handler("staff", async ({ req, db }) => {
  const { dataUrl } = await readBody(req, schema);
  return { url: await storeDataUrlImage(db, dataUrl) };
});
