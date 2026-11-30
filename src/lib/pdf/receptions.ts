import { calculateMargin, getPriceHT } from "../pricing";
import type { Product, Reception, Supplier } from "../types";
import { barcodeImages, createPdf, euro, finishPages, frDate, MARGIN } from "./common";

const receptionTitle = (r: Pick<Reception, "name" | "number" | "id">) => r.name?.toUpperCase() || `Réception n°${r.number ?? r.id.slice(0, 5)}`;

const BARCODE_COLUMN = 5;

/** Liste des prix modifiés par une réception, avec codes-barres pour l'étiquetage. */
export async function downloadPriceChangesPdf(reception: Reception, changes: { product: Product; supplierName: string }[]) {
  if (!changes.length) return;
  const { doc, table } = await createPdf();
  const images = await barcodeImages(changes.map((c) => c.product.barcode1));
  doc.setFontSize(14);
  doc.text(`Changements de prix – ${receptionTitle(reception)}`, MARGIN, 16);
  doc.setFontSize(9);
  doc.text(`Date de réception : ${frDate(reception.date)}`, MARGIN, 22);
  table({
    startY: 28,
    head: [["Produit", "Fournisseur", "PA HT", "PV TTC", "Marge", "Code-barres"]],
    body: changes.map(({ product, supplierName }) => [
      product.name.toUpperCase(),
      supplierName,
      euro(product.purchasePrice),
      euro(product.sellingPrice),
      product.margin != null ? `${product.margin.toFixed(1)} %` : "—",
      product.barcode1 ?? "",
    ]),
    bodyStyles: { minCellHeight: 14 },
    columnStyles: { 0: { cellWidth: 45 }, [BARCODE_COLUMN]: { cellWidth: 45 } },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === BARCODE_COLUMN && images.has(String(data.cell.raw))) data.cell.text = [];
    },
    didDrawCell: (data) => {
      if (data.section !== "body" || data.column.index !== BARCODE_COLUMN) return;
      const img = images.get(String(data.cell.raw));
      if (img) doc.addImage(img, "PNG", data.cell.x + 2, data.cell.y + 1, data.cell.width - 4, data.cell.height - 2);
    },
  });
  finishPages(doc);
  doc.save(`reception_${reception.number ?? reception.id.slice(0, 5)}_prix.pdf`);
}

/** Récapitulatif d'une réception validée (demandé / reçu / prix / marge). */
export async function downloadReceptionRecapPdf(reception: Reception, products: Product[], suppliers: Supplier[]) {
  const { doc, table } = await createPdf();
  const byId = new Map(products.map((p) => [p.id, p]));
  const first = byId.get(reception.items[0]?.productId ?? "");
  const supplierName = suppliers.find((s) => s.id === first?.supplierId)?.name ?? "Fournisseur non spécifié";
  doc.setFontSize(14);
  doc.text(`Récapitulatif – ${receptionTitle(reception)}`, MARGIN, 16);
  doc.setFontSize(9);
  doc.text(`Fournisseur : ${supplierName}    Date : ${frDate(reception.date)}    Créée par : ${reception.creator}`, MARGIN, 22);
  table({
    startY: 28,
    head: [["Produit", "Demandé", "Reçu", "PA HT", "PV HT", "PV TTC", "Marge"]],
    body: reception.items.map((item) => {
      const product = byId.get(item.productId);
      const pa = item.purchasePrice ?? product?.purchasePrice ?? 0;
      const pv = item.sellingPrice ?? product?.sellingPrice ?? 0;
      const margin = calculateMargin(pv, pa, product?.tva);
      return [
        item.productName.toUpperCase(),
        String(item.quantity),
        String(item.receivedQuantity ?? "—"),
        euro(pa),
        euro(getPriceHT(pv, product?.tva)),
        euro(pv),
        isNaN(margin) ? "—" : `${margin.toFixed(1)} %`,
      ];
    }),
  });
  finishPages(doc);
  doc.save(`recap_reception_${reception.number ?? reception.id.slice(0, 5)}.pdf`);
}
