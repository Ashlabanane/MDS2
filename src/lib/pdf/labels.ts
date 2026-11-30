import { barcodeImage, createPdf } from "./common";

export type PriceTag = { productName: string; description?: string; price: string; barcode?: string; photo?: string | null };

async function toJpeg(src: string): Promise<string | null> {
  try {
    return await new Promise<string>((resolve, reject) => {
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("canvas"));
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = reject;
      img.src = src;
    });
  } catch {
    return null;
  }
}

/** Vignettes de prix, 3 par page A4, code-barres EAN-13 quand le code est valide. */
export async function downloadPriceTagsPdf(tags: PriceTag[]) {
  const { doc } = await createPdf();
  const pageWidth = doc.internal.pageSize.getWidth();
  const tagHeight = doc.internal.pageSize.getHeight() / 3;
  const margin = 10;
  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i];
    if (i > 0 && i % 3 === 0) doc.addPage();
    const y = (i % 3) * tagHeight;
    doc.setDrawColor(220);
    doc.line(margin, y + tagHeight - 1, pageWidth - margin, y + tagHeight - 1);
    const photo = tag.photo ? await toJpeg(tag.photo) : null;
    const barcode = tag.barcode ? await barcodeImage(tag.barcode, { height: 50, width: 2 }) : null;
    const hasVisuals = !!(photo || barcode);
    const textX = hasVisuals ? margin + 75 : pageWidth / 2;
    const align = hasVisuals ? "left" : "center";
    if (photo) doc.addImage(photo, "JPEG", margin + 5, y + tagHeight / 2 - 25, 60, 40);
    if (barcode) doc.addImage(barcode, "PNG", margin + 5, y + tagHeight - 32, 60, 22);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(hasVisuals ? 22 : 28);
    doc.text(tag.productName, textX, y + tagHeight * 0.3, { align, maxWidth: hasVisuals ? pageWidth - textX - margin : pageWidth - 2 * margin });
    if (tag.description) {
      doc.setFontSize(14);
      doc.text(tag.description, textX, y + tagHeight * 0.45, { align, maxWidth: hasVisuals ? pageWidth - textX - margin : pageWidth - 2 * margin });
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(48);
    doc.setTextColor(220, 0, 0);
    const priceX = hasVisuals ? textX + (pageWidth - textX - margin) / 2 : pageWidth / 2;
    doc.text(`${tag.price.replace(".", ",")} €`, priceX, y + tagHeight * 0.72, { align: "center" });
    doc.setTextColor(0);
  }
  doc.save("vignettes_prix.pdf");
}
