import { toCsv } from "@/lib/csv";
import { MOVEMENT_LABELS, type BillingDocument, type Client, type Order, type Product, type StockMovement } from "@/lib/types";
import type { Executor } from "../db";
import { listCatalog } from "./catalog";
import { listClients } from "./clients";
import { listDocuments } from "./documents";
import { listStockMovements } from "./history";
import { listOrders } from "./orders";
import { listProducts } from "./products";
import { buildReport } from "./reports";

const date = (iso?: string | Date) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "");
const stamp = () => new Date().toISOString().slice(0, 10);

export async function exportCsv(db: Executor, entity: string, q: URLSearchParams): Promise<{ csv: string; filename: string } | null> {
  switch (entity) {
    case "products": {
      const [products, catalog] = await Promise.all([listProducts(db), listCatalog(db)]);
      const name = (list: { id: string; name: string }[], id?: string) => list.find((x) => x.id === id)?.name ?? "";
      return {
        filename: `produits-${stamp()}.csv`,
        csv: toCsv<Product>(products, [
          { header: "Nom", value: (p) => p.name },
          { header: "Catégorie", value: (p) => p.category },
          { header: "Sous-catégorie", value: (p) => p.subCategory },
          { header: "Fournisseur", value: (p) => name(catalog.suppliers, p.supplierId) },
          { header: "Rayon", value: (p) => name(catalog.rayons, p.rayonId) },
          { header: "Emplacement", value: (p) => name(catalog.locations, p.locationId) },
          { header: "Stock", value: (p) => p.stock },
          { header: "Pack", value: (p) => (p.isPack ? p.packQuantity ?? "" : "") },
          { header: "Prix d'achat HT", value: (p) => p.purchasePrice },
          { header: "Prix de vente TTC", value: (p) => p.sellingPrice },
          { header: "TVA %", value: (p) => p.tva },
          { header: "Marge %", value: (p) => p.margin },
          { header: "DLC", value: (p) => date(p.dlc) },
          { header: "Code-barres", value: (p) => p.barcode1 },
          { header: "Code-barres 2", value: (p) => p.barcode2 },
          { header: "Stand-by", value: (p) => !!p.isStandby },
        ]),
      };
    }
    case "orders": {
      const orders = await listOrders(db, { includeArchived: true });
      return {
        filename: `commandes-${stamp()}.csv`,
        csv: toCsv<Order>(orders, [
          { header: "N°", value: (o) => o.number },
          { header: "Nom", value: (o) => o.name },
          { header: "Demandeur", value: (o) => o.requester },
          { header: "Statut", value: (o) => o.status },
          { header: "Créée le", value: (o) => date(o.date) },
          { header: "Livrée le", value: (o) => date(o.deliveredAt) },
          { header: "Articles", value: (o) => o.items.length },
          { header: "Partielle", value: (o) => !!o.isPartial },
          { header: "Archivée", value: (o) => !!o.archivedAt },
        ]),
      };
    }
    case "documents": {
      const docs = (await listDocuments(db)).filter((d) => d.status === "Finalisé");
      return {
        filename: `documents-${stamp()}.csv`,
        csv: toCsv<BillingDocument>(docs, [
          { header: "Type", value: (d) => d.type },
          { header: "Numéro", value: (d) => d.number },
          { header: "Date", value: (d) => date(d.date) },
          { header: "Client", value: (d) => d.clientName },
          { header: "Référence", value: (d) => d.reference },
          { header: "Total HT", value: (d) => (d.type === "Avoir" ? -d.totals.totalHT : d.totals.totalHT) },
          { header: "TVA", value: (d) => (d.type === "Avoir" ? -1 : 1) * (d.totals.totalTTC - d.totals.totalHT) },
          { header: "Total TTC", value: (d) => (d.type === "Avoir" ? -d.totals.totalTTC : d.totals.totalTTC) },
          { header: "Échéance", value: (d) => date(d.dueDate) },
        ]),
      };
    }
    case "stock-movements": {
      const rows = await listStockMovements(db, { limit: 1000, productId: q.get("productId") ?? undefined });
      return {
        filename: `mouvements-stock-${stamp()}.csv`,
        csv: toCsv<StockMovement>(rows, [
          { header: "Date", value: (m) => new Date(m.createdAt).toLocaleString("fr-FR") },
          { header: "Produit", value: (m) => m.productName },
          { header: "Type", value: (m) => MOVEMENT_LABELS[m.type] ?? m.type },
          { header: "Quantité", value: (m) => m.quantity },
          { header: "Stock avant", value: (m) => m.stockBefore },
          { header: "Stock après", value: (m) => m.stockAfter },
          { header: "Référence", value: (m) => m.referenceLabel },
          { header: "Par", value: (m) => m.userName },
          { header: "Note", value: (m) => m.note },
        ]),
      };
    }
    case "clients": {
      const clients = await listClients(db);
      return {
        filename: `clients-${stamp()}.csv`,
        csv: toCsv<Client>(clients, [
          { header: "Nom", value: (c) => c.name },
          { header: "Adresse", value: (c) => c.address },
          { header: "Code postal", value: (c) => c.postalCode },
          { header: "Ville", value: (c) => c.city },
          { header: "Téléphone", value: (c) => c.phone },
          { header: "E-mail", value: (c) => c.email },
          { header: "SIRET", value: (c) => c.siret },
          { header: "TVA intracom.", value: (c) => c.tvaIntra },
        ]),
      };
    }
    case "stock-value": {
      const report = await buildReport(db, new Date(), new Date());
      return {
        filename: `valeur-stock-${stamp()}.csv`,
        csv: toCsv(report.stock.valuation, [
          { header: "Produit", value: (r) => r.name },
          { header: "Fournisseur", value: (r) => r.supplierName },
          { header: "Catégorie", value: (r) => r.categoryName },
          { header: "Emplacement", value: (r) => r.locationName },
          { header: "Stock", value: (r) => r.stock },
          { header: "Unités", value: (r) => r.stockUnits },
          { header: "PA unitaire HT", value: (r) => r.purchasePrice ?? "" },
          { header: "Valeur HT", value: (r) => r.valueHT },
          { header: "Valeur au prix de vente HT", value: (r) => r.saleValueHT },
        ]),
      };
    }
    case "purchase-prices":
    case "sales-by-product":
    case "sales-by-client": {
      const to = q.get("to") ? new Date(q.get("to")!) : new Date();
      const from = q.get("from") ? new Date(q.get("from")!) : new Date(to.getFullYear(), 0, 1);
      const report = await buildReport(db, from, to);
      if (entity === "purchase-prices") {
        const rows = report.purchases.bySupplier.flatMap((s) => s.products);
        return {
          filename: `achats-et-prix-${stamp()}.csv`,
          csv: toCsv(rows, [
            { header: "Fournisseur", value: (r) => r.supplierName },
            { header: "Article", value: (r) => r.name },
            { header: "Unités achetées", value: (r) => r.units },
            { header: "Achats HT", value: (r) => r.totalHT },
            { header: "PA avant la période", value: (r) => r.previousPrice ?? "" },
            { header: "PA moyen période", value: (r) => r.avgPrice },
            { header: "Évolution %", value: (r) => r.changePct ?? "" },
            { header: "Impact HT", value: (r) => r.priceImpactHT },
            { header: "PV actuel", value: (r) => r.sellingPrice ?? "" },
            { header: "Marge actuelle %", value: (r) => r.margin ?? "" },
          ]),
        };
      }
      if (entity === "sales-by-client") {
        return {
          filename: `ventes-par-client-${stamp()}.csv`,
          csv: toCsv(report.sales.byClient, [
            { header: "Client", value: (r) => r.clientName },
            { header: "Documents", value: (r) => r.documents },
            { header: "CA HT", value: (r) => r.totalHT },
          ]),
        };
      }
      return {
        filename: `ventes-par-produit-${stamp()}.csv`,
        csv: toCsv(report.sales.byProduct, [
          { header: "Produit", value: (r) => r.name },
          { header: "Unités", value: (r) => r.units },
          { header: "CA HT", value: (r) => r.totalHT },
          { header: "Coût HT", value: (r) => r.costHT },
          { header: "Marge HT", value: (r) => r.marginHT },
          { header: "Taux de marge %", value: (r) => (r.totalHT ? (r.marginHT / r.totalHT) * 100 : "") },
        ]),
      };
    }
    default:
      return null;
  }
}
