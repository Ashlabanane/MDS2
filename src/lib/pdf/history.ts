import type { Product, Reception } from "../types";
import { createPdf, finishPages, frDate, MARGIN } from "./common";

export async function downloadReceptionSlipPdf(reception: Reception, products: Product[]) {
  const { doc, table } = await createPdf();
  const byId = new Map(products.map((p) => [p.id, p]));
  doc.setFontSize(14);
  doc.text(`Bon de réception ${reception.name ?? `n°${reception.number ?? reception.id.slice(0, 5)}`}`, MARGIN, 16);
  doc.setFontSize(9);
  doc.text(`Date : ${frDate(reception.date)}    Créé par : ${reception.creator}`, MARGIN, 22);
  table({
    startY: 28,
    head: [["Produit", "Demandé", "Reçu"]],
    body: reception.items.map((i) => [(byId.get(i.productId)?.name ?? i.productName).toUpperCase(), String(i.quantity), String(i.receivedQuantity ?? i.quantity)]),
  });
  finishPages(doc);
  doc.save(`reception_${reception.number ?? reception.id.slice(0, 5)}.pdf`);
}
