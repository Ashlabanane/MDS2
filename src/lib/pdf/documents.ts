import { getPriceHT, lineTotalTTC, lineUnits } from "../pricing";
import type { AppSettings, BillingDocument } from "../types";
import { createPdf, drawClientBlock, drawCompanyBlock, euro, finishPages, frDate, MARGIN } from "./common";

const TITLES: Record<BillingDocument["type"], string> = {
  Devis: "DEVIS",
  Facture: "FACTURE",
  "Bon de livraison": "BON DE LIVRAISON",
  Avoir: "AVOIR",
};

function quantityLabel(item: BillingDocument["items"][number]) {
  if (item.isPricePerKg && item.actualWeight) return `${item.actualWeight.toString().replace(".", ",")} kg`;
  if (item.packQuantity && !item.orderAsUnits) return `${item.originalQuantity} pack(s) de ${item.packQuantity} (${lineUnits(item)} u.)`;
  return `${item.originalQuantity} u.`;
}

/** PDF d'un devis, d'une facture, d'un avoir ou d'un bon de livraison, avec mentions légales. */
export async function downloadDocumentPdf(docData: BillingDocument, settings: AppSettings) {
  const { doc, table } = await createPdf();
  const pageWidth = doc.internal.pageSize.getWidth();
  const isDelivery = docData.type === "Bon de livraison";
  const isDraft = docData.status !== "Finalisé";

  drawCompanyBlock(doc, settings.company);
  drawClientBlock(doc, docData.clientSnapshot ?? { name: docData.clientName });

  let y = 64;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(`${TITLES[docData.type]} ${docData.number ? `N° ${docData.number}` : "(BROUILLON)"}`, MARGIN, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  y += 7;
  const meta = [
    `Date : ${frDate(docData.date)}`,
    docData.dueDate && `Échéance : ${frDate(docData.dueDate)}`,
    docData.reference && `Référence : ${docData.reference}`,
  ].filter(Boolean) as string[];
  meta.forEach((line, i) => doc.text(line, MARGIN, y + i * 5));
  y += meta.length * 5 + 3;

  const head = isDelivery ? [["Désignation", "Quantité"]] : [["Désignation", "Quantité", "PU HT", "TVA", "Total HT"]];
  const body = docData.items.map((item) => {
    if (isDelivery) return [item.productName, quantityLabel(item)];
    const lineHT = getPriceHT(lineTotalTTC(item), item.tva);
    const unitHT = getPriceHT(item.sellingPrice, item.tva);
    return [item.productName, quantityLabel(item), `${euro(unitHT, 3)}${item.isPricePerKg ? "/kg" : ""}`, `${item.tva} %`, euro(lineHT)];
  });
  y = table({
    startY: y,
    head,
    body,
    columnStyles: isDelivery ? {} : { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } },
  });

  if (!isDelivery) {
    const rows: [string, string][] = [["Total HT", euro(docData.totals.totalHT)]];
    for (const [rate, amount] of Object.entries(docData.totals.taxes)) if (amount) rows.push([`TVA ${rate} %`, euro(amount)]);
    rows.push([docData.type === "Avoir" ? "Total TTC à déduire" : "Total TTC", euro(docData.totals.totalTTC)]);
    y += 8;
    if (y + rows.length * 6 > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      y = 20;
    }
    rows.forEach(([label, value], i) => {
      const last = i === rows.length - 1;
      doc.setFont("helvetica", last ? "bold" : "normal");
      doc.setFontSize(last ? 11 : 9);
      doc.text(label, pageWidth - MARGIN - 55, y);
      doc.text(value, pageWidth - MARGIN, y, { align: "right" });
      y += 6;
    });
  }

  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  const mentions: string[] = [];
  if (docData.notes) mentions.push(docData.notes);
  if (docData.type === "Facture") {
    mentions.push(settings.invoice.paymentTermsText);
    if (settings.company.iban) mentions.push(`Règlement par virement : IBAN ${settings.company.iban}`);
    mentions.push(settings.invoice.latePenaltyText);
  }
  if (docData.type === "Devis") mentions.push("Devis valable 30 jours à compter de sa date d'émission.");
  for (const text of mentions.filter(Boolean)) {
    const lines = doc.splitTextToSize(text, pageWidth - 2 * MARGIN);
    if (y + lines.length * 4 > doc.internal.pageSize.getHeight() - 20) {
      doc.addPage();
      y = 20;
    }
    doc.text(lines, MARGIN, y);
    y += lines.length * 4 + 2;
  }

  if (isDraft) {
    doc.setTextColor(220);
    doc.setFontSize(60);
    doc.text("BROUILLON", pageWidth / 2, 160, { align: "center", angle: 30 });
    doc.setTextColor(0);
  }

  const c = settings.company;
  finishPages(
    doc,
    settings.invoice.footerText ||
      [c.legalName || c.name, c.siret && `SIRET ${c.siret}`, c.rcs, c.tvaIntra && `TVA ${c.tvaIntra}`].filter(Boolean).join(" – "),
  );
  doc.save(`${docData.type.toLowerCase().replace(/ /g, "_")}_${docData.number ?? "brouillon"}.pdf`);
}
