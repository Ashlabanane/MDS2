import type { Product } from "./types";

export const normalizeBarcode = (value?: string | null) => (value ?? "").replace(/\s+/g, "");

/** Toutes les valeurs de code-barres d'un produit, champs historiques compris. */
export function productBarcodes(product: Product): string[] {
  const legacy = product as Product & { barcode?: string; barcodes?: string[] };
  const values = [
    product.barcode1,
    product.barcode2,
    product.cartonBarcode1,
    product.cartonBarcode2,
    legacy.barcode,
    ...(Array.isArray(legacy.barcodes) ? legacy.barcodes : []),
  ];
  return values.map(normalizeBarcode).filter(Boolean);
}

export function productHasBarcode(product: Product, barcode: string): boolean {
  const code = normalizeBarcode(barcode);
  return !!code && productBarcodes(product).includes(code);
}

export function findProductByBarcode<T extends Product>(products: T[], barcode: string): T | undefined {
  const code = normalizeBarcode(barcode);
  if (!code) return undefined;
  return products.find((p) => productBarcodes(p).includes(code));
}

/** Indique si le code scanné est un code carton du produit. */
export function isCartonBarcode(product: Product, barcode: string): boolean {
  const code = normalizeBarcode(barcode);
  return [product.cartonBarcode1, product.cartonBarcode2].map(normalizeBarcode).includes(code) && !!code;
}

function gtinChecksum(digits: string): number {
  // digits sans la clé de contrôle ; pondération 3/1 en partant de la droite
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const n = Number(digits[digits.length - 1 - i]);
    sum += i % 2 === 0 ? n * 3 : n;
  }
  return (10 - (sum % 10)) % 10;
}

export function ean13CheckDigit(first12: string): number {
  if (!/^\d{12}$/.test(first12)) throw new Error("12 chiffres attendus");
  return gtinChecksum(first12);
}

export function isValidEan13(code: string): boolean {
  const c = normalizeBarcode(code);
  return /^\d{13}$/.test(c) && gtinChecksum(c.slice(0, 12)) === Number(c[12]);
}

export function isValidEan8(code: string): boolean {
  const c = normalizeBarcode(code);
  return /^\d{8}$/.test(c) && gtinChecksum(c.slice(0, 7)) === Number(c[7]);
}

export type BarcodeFormat = "EAN13" | "EAN8" | "UPC" | "CODE128";

/** Format d'impression adapté : EAN-13/EAN-8 si le code est valide, sinon CODE128. */
export function barcodeFormatFor(code: string): BarcodeFormat {
  const c = normalizeBarcode(code);
  if (isValidEan13(c)) return "EAN13";
  if (isValidEan8(c)) return "EAN8";
  if (/^\d{12}$/.test(c) && isValidEan13("0" + c)) return "UPC";
  return "CODE128";
}
