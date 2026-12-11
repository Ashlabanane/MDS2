import type { Location } from "../types";
import { locationBarcode, type Place } from "../location-code";
import { barcodeImage, createPdf } from "./common";

export type LabelLevel = "location" | "aisle" | "rack" | "slot";

/** Toutes les places d'un emplacement au niveau demandé (allée, rack ou case complète). */
export function placesFor(location: Location, level: LabelLevel): Place[] {
  const aisles = Array.from({ length: location.aisleCount ?? 0 }, (_, i) => String.fromCharCode(65 + i));
  const racks = Array.from({ length: location.rackCount ?? 0 }, (_, i) => i + 1);
  const heights = Array.from({ length: location.heightCount ?? 0 }, (_, i) => i + 1);
  if (level === "location" || !aisles.length) return [{ locationId: location.id }];
  if (level === "aisle" || !racks.length) return aisles.map((aisle) => ({ locationId: location.id, aisle }));
  if (level === "rack" || !heights.length) return aisles.flatMap((aisle) => racks.map((rack) => ({ locationId: location.id, aisle, rack })));
  return aisles.flatMap((aisle) => racks.flatMap((rack) => heights.map((height) => ({ locationId: location.id, aisle, rack, height }))));
}

/** Étiquettes d'emplacement à coller sur les racks : 3 × 8 par page A4, nom en clair et code-barres CODE128. */
export async function downloadLocationLabelsPdf(location: Location, level: LabelLevel) {
  const places = placesFor(location, level);
  const { doc } = await createPdf();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const cols = 3;
  const rows = 8;
  const margin = 8;
  const w = (pageWidth - 2 * margin) / cols;
  const h = (pageHeight - 2 * margin) / rows;
  for (let i = 0; i < places.length; i++) {
    const place = places[i];
    if (i > 0 && i % (cols * rows) === 0) doc.addPage();
    const slot = i % (cols * rows);
    const x = margin + (slot % cols) * w;
    const y = margin + Math.floor(slot / cols) * h;
    doc.setDrawColor(200);
    doc.rect(x + 1, y + 1, w - 2, h - 2);
    const code = `${place.aisle ?? ""}${place.rack ?? ""}${place.height ? String(place.height).padStart(2, "0") : ""}`;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(code ? 16 : 13);
    doc.text(code || location.name.toUpperCase(), x + w / 2, y + 8, { align: "center", maxWidth: w - 6 });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    if (code) doc.text(location.name.toUpperCase(), x + w / 2, y + 12, { align: "center", maxWidth: w - 6 });
    const image = await barcodeImage(locationBarcode(place), { height: 40, width: 1.2, fontSize: 0 });
    if (image) doc.addImage(image, "PNG", x + 4, y + 14, w - 8, h - 17);
  }
  doc.save(`etiquettes_${location.name.replace(/[^\w-]+/g, "_")}.pdf`);
}
