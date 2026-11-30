import { eq } from "drizzle-orm";
import type { Executor } from "../db";
import { images } from "../db/schema";
import { badRequest } from "../http";

const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export function imageUrl(id: string) {
  return `/api/images/${id}`;
}

export async function storeImage(db: Executor, mimeType: string, data: Buffer): Promise<string> {
  if (!ALLOWED.includes(mimeType)) throw badRequest("Format d'image non supporté.");
  if (data.length > MAX_BYTES) throw badRequest("Image trop lourde (2 Mo maximum).");
  const id = crypto.randomUUID();
  await db.insert(images).values({ id, mimeType, data });
  return imageUrl(id);
}

export async function storeDataUrlImage(db: Executor, dataUrl: string): Promise<string> {
  const match = /^data:([^;]+);base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) throw badRequest("Image invalide.");
  return storeImage(db, match[1], Buffer.from(match[2], "base64"));
}

export async function getImage(db: Executor, id: string) {
  const [row] = await db.select().from(images).where(eq(images.id, id));
  return row;
}
