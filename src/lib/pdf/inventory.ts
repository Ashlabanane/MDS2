import type { Product, Supplier } from "../types";
import { createPdf, euro, finishPages, MARGIN } from "./common";

/** Inventaire valorisé au prix d'achat HT, par fournisseur, avec récapitulatif. */
export async function downloadInventoryPdf(products: Product[], suppliers: Supplier[]) {
  const { doc, table } = await createPdf();
  const groups = new Map<string, Product[]>();
  for (const p of products) {
    const name = suppliers.find((s) => s.id === p.supplierId)?.name ?? "Fournisseur non spécifié";
    groups.set(name, [...(groups.get(name) ?? []), p]);
  }
  const summary: [string, number, number, number, number][] = [];
  let first = true;
  for (const [supplier, list] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!first) doc.addPage();
    first = false;
    doc.setFontSize(14);
    doc.text("Inventaire", MARGIN, 16);
    doc.setFontSize(9);
    doc.text(`Date : ${new Date().toLocaleDateString("fr-FR")}    Fournisseur : ${supplier}`, MARGIN, 22);
    const totals: Record<string, number> = {};
    let total = 0;
    const body = list.map((p) => {
      const units = p.isPack ? p.stock * (p.packQuantity || 1) : p.stock;
      const value = Math.max(0, units) * (p.purchasePrice ?? 0);
      total += value;
      totals[p.tva ?? "?"] = (totals[p.tva ?? "?"] ?? 0) + value;
      return [p.name.toUpperCase(), p.isPack ? `${p.stock} (${units} u.)` : String(p.stock), euro(p.purchasePrice), euro(value)];
    });
    let y = table({ startY: 28, head: [["Produit", "Stock", "PA HT", "Valeur HT"]], body }) + 8;
    doc.setFontSize(9);
    for (const [rate, value] of Object.entries(totals)) {
      doc.text(`Total HT (TVA ${rate} %) : ${euro(value)}`, MARGIN, y);
      y += 5;
    }
    doc.setFont("helvetica", "bold");
    doc.text(`Total achat HT : ${euro(total)}`, MARGIN, y);
    doc.setFont("helvetica", "normal");
    summary.push([supplier, total, totals["5.5"] ?? 0, totals["10"] ?? 0, totals["20"] ?? 0]);
  }
  doc.addPage();
  doc.setFontSize(14);
  doc.text("Récapitulatif de l'inventaire", MARGIN, 16);
  const y = table({
    startY: 22,
    head: [["Fournisseur", "TVA 5,5 %", "TVA 10 %", "TVA 20 %", "Total HT"]],
    body: summary.map(([s, t, a, b, c]) => [s, euro(a), euro(b), euro(c), euro(t)]),
  });
  doc.setFont("helvetica", "bold");
  doc.text(`Total général HT : ${euro(summary.reduce((s, r) => s + r[1], 0))}`, MARGIN, y + 10);
  finishPages(doc);
  doc.save(`inventaire_${new Date().toISOString().slice(0, 10)}.pdf`);
}
