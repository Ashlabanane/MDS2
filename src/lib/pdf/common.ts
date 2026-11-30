/**
 * Socle commun des PDF. jsPDF, jspdf-autotable et jsbarcode sont chargés à la
 * demande : ils ne pèsent plus sur le chargement initial de l'application.
 */
import type { jsPDF as JsPdfType } from "jspdf";
import type { UserOptions } from "jspdf-autotable";
import { barcodeFormatFor } from "../barcode";
import type { ClientSnapshot, CompanySettings } from "../types";

export type Pdf = JsPdfType & { lastAutoTable?: { finalY: number } };

export async function createPdf(): Promise<{ doc: Pdf; table: (options: UserOptions) => number }> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF() as Pdf;
  const table = (options: UserOptions) => {
    autoTable(doc, { theme: "grid", styles: { fontSize: 8 }, headStyles: { fillColor: [36, 99, 235] }, ...options });
    return doc.lastAutoTable?.finalY ?? 0;
  };
  return { doc, table };
}

/** Montant formaté pour jsPDF (pas d'espace fine insécable, non gérée par les polices standard). */
export const euro = (n: number | undefined | null, digits = 2) =>
  `${(Number.isFinite(n) ? (n as number) : 0).toFixed(digits).replace(".", ",")} €`;

export const frDate = (iso?: string | Date | null) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "");

export const MARGIN = 12;

export function drawCompanyBlock(doc: Pdf, company: CompanySettings, y = 14) {
  const width = doc.internal.pageSize.getWidth() / 2 - MARGIN - 4;
  doc.setDrawColor(190);
  doc.roundedRect(MARGIN, y, width, 38, 2, 2, "S");
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text(company.name.toUpperCase(), MARGIN + 4, y + 7);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const lines = [
    [company.legalName, company.legalForm && company.capital ? `${company.legalForm} au capital de ${company.capital}` : company.legalForm]
      .filter(Boolean)
      .join(" – "),
    company.address,
    `${company.postalCode} ${company.city}`.trim(),
    [company.siret && `SIRET ${company.siret}`, company.rcs].filter(Boolean).join(" – "),
    company.tvaIntra && `TVA intracom. ${company.tvaIntra}`,
    [company.phone, company.email].filter(Boolean).join(" – "),
  ].filter((l): l is string => !!l && !!l.trim());
  lines.slice(0, 6).forEach((line, i) => doc.text(line, MARGIN + 4, y + 13 + i * 4.2, { maxWidth: width - 8 }));
}

export function drawClientBlock(doc: Pdf, client: Partial<ClientSnapshot> | null | undefined, y = 14) {
  if (!client?.name) return;
  const pageWidth = doc.internal.pageSize.getWidth();
  const x = pageWidth / 2 + 4;
  const width = pageWidth / 2 - MARGIN - 4;
  doc.setDrawColor(190);
  doc.roundedRect(x, y, width, 38, 2, 2, "S");
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text(client.name.toUpperCase(), x + 4, y + 7, { maxWidth: width - 8 });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const lines = [
    client.address,
    `${client.postalCode ?? ""} ${client.city ?? ""}`.trim(),
    client.phone,
    client.siret && `SIRET ${client.siret}`,
    client.tvaIntra && `TVA intracom. ${client.tvaIntra}`,
  ].filter((l): l is string => !!l && !!l.trim());
  lines.forEach((line, i) => doc.text(line, x + 4, y + 13 + i * 4.2, { maxWidth: width - 8 }));
}

/** Ajoute « page n / total » et un pied de page sur chaque page. */
export function finishPages(doc: Pdf, footer?: string) {
  const pages = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(120);
    if (footer) doc.text(footer, width / 2, height - 10, { align: "center", maxWidth: width - 2 * MARGIN });
    doc.text(`Page ${i} / ${pages}`, width - MARGIN, height - 5, { align: "right" });
    doc.setTextColor(0);
  }
}

/** Image PNG d'un code-barres : EAN-13 / EAN-8 si le code est valide, sinon CODE128. */
export async function barcodeImage(code: string, options: { height?: number; width?: number; fontSize?: number } = {}): Promise<string | null> {
  if (!code) return null;
  const { default: JsBarcode } = await import("jsbarcode");
  const canvas = document.createElement("canvas");
  const render = (format: string) =>
    JsBarcode(canvas, code, {
      format,
      height: options.height ?? 40,
      width: options.width ?? 1.5,
      displayValue: true,
      fontSize: options.fontSize ?? 12,
      margin: 2,
      flat: format.startsWith("EAN"),
    });
  try {
    render(barcodeFormatFor(code));
  } catch {
    try {
      render("CODE128");
    } catch {
      return null;
    }
  }
  return canvas.toDataURL("image/png");
}

/** Précharge les images de codes-barres d'une liste (utilisées ensuite de façon synchrone dans autoTable). */
export async function barcodeImages(codes: (string | undefined)[]) {
  const map = new Map<string, string>();
  for (const code of new Set(codes.filter(Boolean) as string[])) {
    const img = await barcodeImage(code);
    if (img) map.set(code, img);
  }
  return map;
}
