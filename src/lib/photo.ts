import { api } from "./api";

/** Réduit une photo (côté le plus long ≤ maxSize px) et la renvoie en JPEG base64. */
export async function resizePhoto(file: File, maxSize = 1280, quality = 0.8): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Photo illisible."));
      image.src = url;
    });
    const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Envoie une photo (réduite) et renvoie son adresse /api/images/…. */
export async function uploadPhoto(file: File): Promise<string> {
  const dataUrl = await resizePhoto(file);
  const { url } = await api.post<{ url: string }>("/api/images", { dataUrl });
  return url;
}
