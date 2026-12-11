import { getPriceHT, lineTotalTTC, lineUnits, computeTotals } from "../pricing";
import type { Client, CompanySettings, Order, OrderItem, Product } from "../types";
import { createPdf, drawClientBlock, drawCompanyBlock, euro, finishPages, frDate, MARGIN } from "./common";

export const orderTitle = (order: Pick<Order, "name" | "number" | "id">) =>
  order.name?.toUpperCase() || `Commande n°${order.number ?? order.id.slice(0, 5)}`;

type Kind = "commande" | "livraison" | "devis";

/** Bon de commande, bon de livraison ou devis d'une commande (avec prix). */
export async function downloadOrderPdf(options: {
  order: Order;
  items?: OrderItem[];
  products: (Pick<Product, "id" | "isPack" | "packQuantity" | "isPricePerKg"> & { weight?: number })[];
  company: CompanySettings;
  client?: Partial<Client> | null;
  kind: Kind;
}) {
  const { order, products, company, client, kind } = options;
  const items = options.items ?? order.items;
  const byId = new Map(products.map((p) => [p.id, p]));
  const { doc, table } = await createPdf();
  const pageWidth = doc.internal.pageSize.getWidth();

  drawCompanyBlock(doc, company);
  drawClientBlock(doc, client ? { ...client, name: client.name ?? "" } : null);

  const title = { commande: "BON DE COMMANDE", livraison: "BON DE LIVRAISON", devis: "DEVIS" }[kind];
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(`${title} – ${orderTitle(order)}`, MARGIN, 64);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  // Commande livrée : la date du document est celle de la livraison.
  const delivered = order.status === "Livré" && order.deliveredAt;
  doc.text(
    delivered && kind !== "devis" ? `Livrée le : ${frDate(order.deliveredAt)}` : `Date : ${frDate(kind === "livraison" ? order.deliveredAt ?? order.date : order.date)}`,
    MARGIN,
    71,
  );
  if (order.requestedDeliveryDate) doc.text(`Livraison souhaitée : ${frDate(order.requestedDeliveryDate)}`, MARGIN, 76);

  const lines = items
    .map((item) => {
      const qty = kind === "livraison" ? item.deliveredQuantity ?? item.originalQuantity : item.originalQuantity;
      return { item: { ...item, originalQuantity: qty }, product: byId.get(item.productId) };
    })
    .filter(({ item }) => item.originalQuantity > 0);

  let totalWeight = 0;
  const body = lines.map(({ item, product }) => {
    const units = lineUnits(item, product);
    if (product?.weight) totalWeight += product.weight * units;
    const qtyLabel =
      product?.isPack && !item.orderAsUnits ? `${item.originalQuantity} pack(s) de ${product.packQuantity}` : `${item.originalQuantity} u.`;
    const ttc = lineTotalTTC(item, product);
    return [item.productName.toUpperCase(), qtyLabel, euro(getPriceHT(item.sellingPrice ?? 0, item.tva), 3), `${item.tva ?? "0"} %`, euro(getPriceHT(ttc, item.tva))];
  });
  let y = table({
    startY: 82,
    head: [["Produit", "Quantité", "PU HT", "TVA", "Total HT"]],
    body,
    columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } },
  });

  const totals = computeTotals(lines.map(({ item, product }) => ({ totalTTC: lineTotalTTC(item, product), tva: item.tva })));
  y += 8;
  doc.setFontSize(9);
  if (totalWeight) doc.text(`Poids brut : ${(totalWeight / 1000).toFixed(2).replace(".", ",")} kg`, MARGIN, y);
  doc.text(`Total HT : ${euro(totals.totalHT)}`, pageWidth - MARGIN, y, { align: "right" });
  for (const [rate, amount] of Object.entries(totals.taxes)) {
    if (!amount) continue;
    y += 5;
    doc.text(`dont TVA ${rate} % : ${euro(amount)}`, pageWidth - MARGIN, y, { align: "right" });
  }
  y += 7;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`Total TTC : ${euro(totals.totalTTC)}`, pageWidth - MARGIN, y, { align: "right" });

  if (order.note) {
    y += 10;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(doc.splitTextToSize(`Note : ${order.note}`, pageWidth - 2 * MARGIN), MARGIN, y);
  }
  finishPages(doc, company.legalName || company.name);
  doc.save(`${kind}_${orderTitle(order).replace(/[^\w-]+/g, "_")}.pdf`);
}

/** Récapitulatif de plusieurs commandes (quantités seulement). */
export async function downloadOrdersSummaryPdf(orders: Order[], title: string, separate = false) {
  if (separate) {
    for (const order of orders) await downloadOrdersSummaryPdf([order], orderTitle(order));
    return;
  }
  const { doc, table } = await createPdf();
  doc.setFontSize(14);
  doc.text(title, MARGIN, 16);
  let y = 24;
  for (const order of orders) {
    doc.setFontSize(10);
    doc.text(`${orderTitle(order)} – ${order.status === "Livré" && order.deliveredAt ? `livrée le ${frDate(order.deliveredAt)}` : frDate(order.date)}`, MARGIN, y);
    y = table({ startY: y + 2, head: [["Produit", "Quantité"]], body: order.items.map((i) => [i.productName.toUpperCase(), String(i.deliveredQuantity ?? i.originalQuantity)]) }) + 8;
  }
  finishPages(doc);
  doc.save(`${title.replace(/[^\w-]+/g, "_")}.pdf`);
}
