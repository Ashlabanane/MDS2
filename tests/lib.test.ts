import { describe, expect, it } from "vitest";
import { calculateMargin, clientUnitPrice, computeTotals, getPriceHT, lineTotalTTC, sellingPriceForMargin } from "@/lib/pricing";
import { barcodeFormatFor, ean13CheckDigit, findProductByBarcode, isCartonBarcode, isValidEan13 } from "@/lib/barcode";
import { toCsv } from "@/lib/csv";
import { calculatePalletDistribution } from "@/lib/utils";
import { withDefaults } from "@/lib/defaults";
import type { Product } from "@/lib/types";

const product = (p: Partial<Product>): Product => ({ id: "p", name: "P", stock: 0, image: "", isPack: false, ...p });

describe("prix et marges", () => {
  it("convertit TTC → HT pour les trois taux", () => {
    expect(getPriceHT(10.55, "5.5")).toBeCloseTo(10);
    expect(getPriceHT(11, "10")).toBeCloseTo(10);
    expect(getPriceHT(12, "20")).toBeCloseTo(10);
  });

  it("calcule la marge et le prix pour une marge cible", () => {
    expect(calculateMargin(12, 5, "20")).toBeCloseTo(50);
    expect(sellingPriceForMargin(5, 50, "20")).toBeCloseTo(12);
    expect(calculateMargin(undefined, 5, "20")).toBeNaN();
  });

  it("totalise packs, unités et produits au poids", () => {
    const pack = product({ isPack: true, packQuantity: 6 });
    expect(lineTotalTTC({ originalQuantity: 2, sellingPrice: 1.5, orderAsUnits: false }, pack)).toBeCloseTo(18);
    expect(lineTotalTTC({ originalQuantity: 2, sellingPrice: 1.5, orderAsUnits: true }, pack)).toBeCloseTo(3);
    expect(lineTotalTTC({ originalQuantity: 3, sellingPrice: 10, actualWeight: 2.5, isPricePerKg: true })).toBeCloseTo(25);
    const totals = computeTotals([
      { totalTTC: 12, tva: "20" },
      { totalTTC: 10.55, tva: "5.5" },
    ]);
    expect(totals).toEqual({ totalHT: 20, totalTTC: 22.55, taxes: { "20": 2, "5.5": 0.55 } });
  });

  it("applique le prix client (prix du pack pour un produit en pack)", () => {
    const pack = product({ id: "a", isPack: true, packQuantity: 6, sellingPrice: 2 });
    expect(clientUnitPrice(pack, { customPrices: { a: 9 } })).toBeCloseTo(1.5);
    expect(clientUnitPrice(pack, { customPrices: {} })).toBe(2);
  });
});

describe("codes-barres", () => {
  it("valide les EAN-13 et choisit le bon format d'impression", () => {
    expect(ean13CheckDigit("400638133393")).toBe(1);
    expect(isValidEan13("4006381333931")).toBe(true);
    expect(isValidEan13("4006381333932")).toBe(false);
    expect(barcodeFormatFor("4006381333931")).toBe("EAN13");
    expect(barcodeFormatFor("ABC-123")).toBe("CODE128");
  });

  it("retrouve un produit par code unité, carton ou ancien champ", () => {
    const products = [
      product({ id: "1", barcode1: "111", cartonBarcode1: "999" }),
      { ...product({ id: "2" }), barcode: "222" } as Product,
    ];
    expect(findProductByBarcode(products, " 111 ")?.id).toBe("1");
    expect(findProductByBarcode(products, "222")?.id).toBe("2");
    expect(isCartonBarcode(products[0], "999")).toBe(true);
    expect(isCartonBarcode(products[0], "111")).toBe(false);
  });
});

describe("export CSV", () => {
  it("produit un CSV Excel français", () => {
    const csv = toCsv([{ a: "x;y", b: 1.5 }], [
      { header: "A", value: (r) => r.a },
      { header: "B", value: (r) => r.b },
    ]);
    expect(csv).toBe('﻿A;B\r\n"x;y";1,5');
  });
});

describe("palettisation", () => {
  it("répartit sans dépasser une palette", () => {
    const p = product({ id: "x", itemsPerPallet: 10, weight: 1000 });
    const { pallets, offPalletItems } = calculatePalletDistribution([{ productId: "x", productName: "X", originalQuantity: 25 }], [p], []);
    expect(pallets).toHaveLength(3);
    expect(pallets.reduce((n, pl) => n + pl.items[0].originalQuantity, 0)).toBe(25);
    expect(offPalletItems).toHaveLength(0);
  });
});

describe("paramètres", () => {
  it("complète les paramètres enregistrés avec les valeurs par défaut", () => {
    const s = withDefaults({ lowStockThreshold: 3 } as never);
    expect(s.lowStockThreshold).toBe(3);
    expect(s.vatRates).toContain("10");
    expect(s.invoice.prefixes.Facture).toBe("F");
  });
});
