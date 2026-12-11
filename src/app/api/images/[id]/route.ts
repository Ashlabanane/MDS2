import { NextResponse } from "next/server";
import { handler, notFound } from "@/server/http";
import { getImage } from "@/server/services/images";

// Public : les photos produit sont aussi servies à l'optimiseur d'images de Next.
export const GET = handler<{ id: string }>("public", async ({ db, params }) => {
  const image = await getImage(db, params.id);
  if (!image) throw notFound("Image introuvable.");
  return new NextResponse(new Uint8Array(image.data), {
    headers: {
      "Content-Type": image.mimeType,
      "Cache-Control": "public, max-age=31536000, immutable",
      // Une photo ne change jamais (nouvel envoi = nouvel identifiant) : le CDN de Vercel la garde un an,
      // Neon ne la renvoie qu'une fois par région au lieu d'une fois par appareil.
      "CDN-Cache-Control": "public, s-maxage=31536000, immutable",
    },
  });
});
