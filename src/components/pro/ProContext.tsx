"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import useSWR, { type KeyedMutator } from "swr";
import { fetcher } from "@/lib/api";
import { lineTotalTTC } from "@/lib/pricing";
import type { AppSettings, Category, Client, CompanySettings, Order } from "@/lib/types";
import type { ProProduct } from "@/server/services/pro";

export type CartLine = { productId: string; quantity: number };
type ProInfo = { client: Omit<Client, "customPrices" | "proAccessCode" | "availableProductIds">; company: CompanySettings; invoice: AppSettings["invoice"] };

type ProContextValue = {
  clientId: string;
  isPatron: boolean;
  info?: ProInfo;
  products: ProProduct[];
  productsById: Map<string, ProProduct>;
  categories: Category[];
  catalogLoading: boolean;
  orders: Order[];
  ordersLoading: boolean;
  refreshOrders: KeyedMutator<Order[]>;
  /** Produits déjà commandés par ce client, du plus fréquent au moins fréquent. */
  usualIds: string[];
  /** Dernière commande envoyée (hors paniers et refus). */
  lastOrder?: Order;
  /** Ajoute ?clientId= quand le Patron consulte le portail d'un client. */
  withClient: (url: string) => string;
  cart: CartLine[];
  cartCount: number;
  cartTotal: number;
  setQuantity: (productId: string, quantity: number) => void;
  addLines: (lines: CartLine[]) => number;
  clearCart: () => void;
};

const ProContext = createContext<ProContextValue | undefined>(undefined);

export const proLineTotal = (product: ProProduct, quantity: number) =>
  lineTotalTTC({ originalQuantity: quantity, sellingPrice: product.unitPrice, orderAsUnits: !product.isPack }, product);

export function ProProvider({ clientId, isPatron, children }: { clientId: string; isPatron: boolean; children: ReactNode }) {
  const withClient = useCallback(
    (url: string) => (isPatron ? `${url}${url.includes("?") ? "&" : "?"}clientId=${encodeURIComponent(clientId)}` : url),
    [isPatron, clientId],
  );
  const info = useSWR<ProInfo>(withClient("/api/pro/me"), fetcher, { revalidateOnFocus: false });
  // Revalidé par ETag : 304 sans contenu tant que le catalogue ne change pas.
  const catalog = useSWR<{ products: ProProduct[]; categories: Category[] }>(withClient("/api/pro/catalog"), fetcher, { refreshInterval: 120_000 });
  const orders = useSWR<Order[]>(withClient("/api/pro/orders"), fetcher, { refreshInterval: 30_000 });

  const storageKey = `mds-cart-${clientId}`;
  const [cart, setCart] = useState<CartLine[]>([]);
  useEffect(() => {
    try {
      setCart(JSON.parse(localStorage.getItem(storageKey) ?? "[]") as CartLine[]);
    } catch {
      setCart([]);
    }
  }, [storageKey]);
  // Mise à jour à partir de l'état le plus récent : plusieurs clics rapides ne s'écrasent pas.
  const persist = useCallback(
    (update: (prev: CartLine[]) => CartLine[]) => {
      setCart((prev) => {
        const next = update(prev);
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // stockage indisponible : le panier reste en mémoire
        }
        return next;
      });
    },
    [storageKey],
  );

  const products = useMemo(() => catalog.data?.products ?? [], [catalog.data]);
  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const { usualIds, lastOrder } = useMemo(() => {
    const counts = new Map<string, number>();
    let last: Order | undefined;
    for (const order of orders.data ?? []) {
      if (order.status === "Panier" || order.status === "Refusé") continue;
      if (!last || order.date > last.date) last = order;
      for (const item of order.items) counts.set(item.productId, (counts.get(item.productId) ?? 0) + 1);
    }
    const ids = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
    return { usualIds: ids, lastOrder: last };
  }, [orders.data]);

  const value = useMemo<ProContextValue>(() => {
    // Les produits retirés du catalogue sortent du panier.
    const visibleCart = catalog.data ? cart.filter((l) => productsById.has(l.productId)) : cart;
    return {
      clientId,
      isPatron,
      info: info.data,
      products,
      productsById,
      categories: catalog.data?.categories ?? [],
      catalogLoading: !catalog.data,
      orders: orders.data ?? [],
      ordersLoading: !orders.data,
      refreshOrders: orders.mutate,
      usualIds: usualIds.filter((id) => productsById.has(id)),
      lastOrder,
      withClient,
      cart: visibleCart,
      cartCount: visibleCart.reduce((n, l) => n + l.quantity, 0),
      cartTotal: visibleCart.reduce((n, l) => {
        const p = productsById.get(l.productId);
        return p ? n + proLineTotal(p, l.quantity) : n;
      }, 0),
      setQuantity: (productId, quantity) =>
        persist((prev) => {
          if (quantity <= 0) return prev.filter((l) => l.productId !== productId);
          return prev.some((l) => l.productId === productId)
            ? prev.map((l) => (l.productId === productId ? { ...l, quantity } : l))
            : [...prev, { productId, quantity }];
        }),
      addLines: (lines) => {
        const valid = lines.filter((line) => productsById.has(line.productId) && line.quantity > 0);
        persist((prev) => {
          const next = prev.map((l) => ({ ...l }));
          for (const line of valid) {
            const existing = next.find((l) => l.productId === line.productId);
            if (existing) existing.quantity += line.quantity;
            else next.push({ ...line });
          }
          return next;
        });
        return valid.length;
      },
      clearCart: () => persist(() => []),
    };
  }, [catalog.data, cart, clientId, isPatron, info.data, orders.data, orders.mutate, persist, products, productsById, usualIds, lastOrder, withClient]);

  return <ProContext.Provider value={value}>{children}</ProContext.Provider>;
}

export function usePro() {
  const context = useContext(ProContext);
  if (!context) throw new Error("usePro doit être utilisé dans le portail Pro");
  return context;
}
