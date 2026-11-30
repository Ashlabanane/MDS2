import type { NextRequest } from "next/server";
import { z } from "zod";
import { clientUnitPrice, clientSalePrice } from "@/lib/pricing";
import type { Order, OrderItem, SessionInfo } from "@/lib/types";
import type { Db, Executor } from "../db";
import { badRequest, forbidden, type Actor } from "../http";
import { getClient } from "./clients";
import { listCatalog } from "./catalog";
import type { NotificationBuffer } from "./notifications";
import { createOrder } from "./orders";
import { listProducts } from "./products";

/** Client concerné : le sien pour un compte Pro, celui choisi (?clientId=) pour le Patron. */
export function proClientId(session: SessionInfo, req: NextRequest): string {
  if (session.role === "Pro") {
    if (!session.clientId) throw forbidden();
    return session.clientId;
  }
  const clientId = req.nextUrl.searchParams.get("clientId");
  if (!clientId) throw badRequest("Client non précisé.");
  return clientId;
}

export type ProProduct = {
  id: string;
  name: string;
  image: string;
  categoryId?: string;
  subCategoryId?: string;
  isPack: boolean;
  packQuantity?: number;
  isPricePerKg?: boolean;
  tva?: string;
  unitPrice: number;
  salePrice: number;
  available: boolean;
};

/** Catalogue visible par le client, avec ses prix (sans prix d'achat ni marge). */
export async function proCatalog(db: Executor, clientId: string) {
  const [client, products, catalog] = await Promise.all([getClient(db, clientId), listProducts(db), listCatalog(db)]);
  const allowed = client.availableProductIds?.length ? new Set(client.availableProductIds) : null;
  const items: ProProduct[] = products
    .filter((p) => !p.isStandby && (!allowed || allowed.has(p.id)))
    .map((p) => ({
      id: p.id,
      name: p.name.trim(),
      image: p.image,
      categoryId: p.categoryId,
      subCategoryId: p.subCategoryId,
      isPack: p.isPack,
      packQuantity: p.packQuantity,
      isPricePerKg: p.isPricePerKg,
      tva: p.tva,
      unitPrice: clientUnitPrice(p, client),
      salePrice: clientSalePrice(p, client),
      available: p.stock > 0,
    }));
  return { products: items, categories: catalog.categories };
}

export const proOrderSchema = z.object({
  items: z.array(z.object({ productId: z.string(), quantity: z.number().positive() })).min(1, "Le panier est vide."),
  status: z.enum(["Panier", "En attente"]).default("En attente"),
  note: z.string().optional(),
  requestedDeliveryDate: z.string().datetime({ offset: true }).optional(),
});

/** Commande passée par un client : prix et unités calculés côté serveur. */
export async function placeProOrder(db: Db, notify: NotificationBuffer, clientId: string, input: z.infer<typeof proOrderSchema>): Promise<Order> {
  const client = await getClient(db, clientId);
  const { products } = await proCatalog(db, clientId);
  const byId = new Map(products.map((p) => [p.id, p]));
  const items: OrderItem[] = input.items.map((line) => {
    const product = byId.get(line.productId);
    if (!product) throw badRequest("Un produit du panier n'est plus disponible.");
    return {
      productId: product.id,
      productName: product.name.trim().toUpperCase(),
      originalQuantity: line.quantity,
      orderAsUnits: !product.isPack,
      sellingPrice: product.unitPrice,
      tva: product.tva as OrderItem["tva"],
    };
  });
  const actor: Actor = { name: client.name, role: "Pro", clientId };
  return createOrder(db, actor, notify, {
    items,
    status: input.status,
    name: `${client.name} - Commande`,
    clientId,
    note: input.note,
    requestedDeliveryDate: input.requestedDeliveryDate,
  });
}
