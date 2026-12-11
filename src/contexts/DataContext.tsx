"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import useSWR, { type SWRConfiguration } from "swr";
import { fetcher } from "@/lib/api";
import { createDeltaFetcher } from "@/lib/delta";
import { DEFAULT_SETTINGS } from "@/lib/defaults";
import type {
  AppSettings,
  Category,
  Client,
  Location,
  Order,
  Product,
  ProductStats,
  Rayon,
  Reception,
  StockAlert,
  Supplier,
} from "@/lib/types";

export const DATA_KEYS = {
  products: "/api/products",
  orders: "/api/orders",
  receptions: "/api/receptions",
  alerts: "/api/stock-alerts",
  catalog: "/api/catalog",
  clients: "/api/clients",
  settings: "/api/settings",
  stats: "/api/products/stats",
} as const;

type Catalog = { categories: Category[]; locations: Location[]; suppliers: Supplier[]; rayons: Rayon[] };
type SettingsResponse = { settings: AppSettings; emailConfigured: boolean };

type DataContextType = {
  products: Product[];
  orders: Order[];
  receptions: Reception[];
  stockAlerts: StockAlert[];
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: Rayon[];
  clients: Client[];
  settings: AppSettings;
  emailConfigured: boolean;
  productStats: ProductStats;
  isLoading: boolean;
  /** Erreur de synchronisation (serveur injoignable…), affichée en bandeau. */
  syncError: Error | undefined;
  refresh: {
    products: () => Promise<unknown>;
    orders: () => Promise<unknown>;
    receptions: () => Promise<unknown>;
    alerts: () => Promise<unknown>;
    catalog: () => Promise<unknown>;
    clients: () => Promise<unknown>;
    settings: () => Promise<unknown>;
    stats: () => Promise<unknown>;
    all: () => Promise<unknown>;
  };
};

const DataContext = createContext<DataContextType | undefined>(undefined);

const byName = (a: Product, b: Product) => a.name.localeCompare(b.name, "fr");
const byDateDesc = (a: Order, b: Order) => b.date.localeCompare(a.date);

const EMPTY_STATS: ProductStats = { lastOrderDates: {}, deliveredUnits: {} };

function useCollection<T>(key: string | null, refreshInterval: number, options: SWRConfiguration<T> & { fetcher?: (url: string) => Promise<T> } = {}) {
  const { fetcher: customFetcher, ...config } = options;
  return useSWR<T>(key, customFetcher ?? fetcher, { refreshInterval, revalidateOnFocus: true, dedupingInterval: 2000, keepPreviousData: true, ...config });
}

type DataKey = keyof typeof DATA_KEYS;

/**
 * Collections utiles à chaque page : le catalogue produits pèse plus d'1 Mo,
 * inutile de le charger pour afficher une liste de factures ou les paramètres.
 */
function neededKeys(pathname: string): Set<DataKey> {
  if (pathname === "/") return new Set(Object.keys(DATA_KEYS) as DataKey[]);
  if (pathname.startsWith("/orders/")) return new Set(["products", "catalog", "settings"]);
  if (pathname.startsWith("/billing/")) return new Set(["products", "clients", "settings"]);
  if (pathname.startsWith("/pricing")) return new Set(["products", "clients", "catalog", "settings"]);
  if (pathname.startsWith("/billing") || pathname.startsWith("/settings") || pathname.startsWith("/reports")) return new Set(["settings"]);
  return new Set(["products", "orders", "receptions", "alerts", "catalog", "clients", "settings"]);
}

/** Données partagées de l'espace équipe : chargées à la demande, revalidées par ETag (304 si rien n'a changé). */
export function DataProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const needs = useMemo(() => neededKeys(pathname), [pathname]);
  const key = (k: DataKey) => (needs.has(k) ? DATA_KEYS[k] : null);
  // Produits et commandes : synchro par différences. Le premier appel charge tout, les suivants
  // (mêmes fréquences) ne rapatrient que ce qui a changé : quelques Ko au lieu du catalogue entier.
  const [productsFetcher] = useState(() => createDeltaFetcher<Product>(byName));
  const [ordersFetcher] = useState(() => createDeltaFetcher<Order>(byDateDesc));
  const products = useCollection<Product[]>(key("products"), 30_000, { fetcher: productsFetcher });
  const orders = useCollection<Order[]>(key("orders"), 10_000, { fetcher: ordersFetcher });
  const receptions = useCollection<Reception[]>(key("receptions"), 15_000);
  const alerts = useCollection<StockAlert[]>(key("alerts"), 30_000);
  const catalog = useCollection<Catalog>(key("catalog"), 120_000);
  const clients = useCollection<Client[]>(key("clients"), 120_000);
  const settings = useCollection<SettingsResponse>(key("settings"), 300_000);
  const stats = useCollection<ProductStats>(key("stats"), 120_000);

  const value = useMemo<DataContextType>(() => {
    const refresh = {
      products: () => Promise.all([products.mutate(), stats.mutate()]),
      orders: () => Promise.all([orders.mutate(), products.mutate()]),
      receptions: () => Promise.all([receptions.mutate(), products.mutate(), alerts.mutate()]),
      alerts: () => Promise.all([alerts.mutate(), products.mutate()]),
      catalog: () => Promise.all([catalog.mutate(), products.mutate()]),
      clients: () => clients.mutate(),
      settings: () => settings.mutate(),
      stats: () => stats.mutate(),
      all: () =>
        Promise.all([
          products.mutate(),
          orders.mutate(),
          receptions.mutate(),
          alerts.mutate(),
          catalog.mutate(),
          clients.mutate(),
          settings.mutate(),
          stats.mutate(),
        ]),
    };
    return {
      products: products.data ?? [],
      orders: orders.data ?? [],
      receptions: receptions.data ?? [],
      stockAlerts: alerts.data ?? [],
      categories: catalog.data?.categories ?? [],
      locations: catalog.data?.locations ?? [],
      suppliers: catalog.data?.suppliers ?? [],
      rayons: catalog.data?.rayons ?? [],
      clients: clients.data ?? [],
      settings: settings.data?.settings ?? DEFAULT_SETTINGS,
      emailConfigured: settings.data?.emailConfigured ?? false,
      productStats: stats.data ?? EMPTY_STATS,
      // En cours de chargement tant qu'une collection utile à la page manque.
      isLoading: (needs.has("products") && !products.data) || (needs.has("catalog") && !catalog.data) || (needs.has("orders") && !orders.data),
      syncError: products.error ?? orders.error ?? catalog.error ?? settings.error,
      refresh,
    };
  }, [needs, products, orders, receptions, alerts, catalog, clients, settings, stats]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData() {
  const context = useContext(DataContext);
  if (!context) throw new Error("useData doit être utilisé dans un DataProvider");
  return context;
}

/** Variante tolérante (composants partagés avec le portail Pro). */
export function useOptionalData() {
  return useContext(DataContext);
}
