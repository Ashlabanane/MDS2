"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import FullPageLoader from "../layout/FullPageLoader";
import { useAuth } from "@/hooks/useAuth";
import { useData } from "@/contexts/DataContext";
import { api } from "@/lib/api";
import { runAction } from "@/lib/action";
import type {
  Client,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  ProductInput,
  Reception,
  ReceptionItem,
  ReceptionStatus,
  StockAlert,
} from "@/lib/types";
import type { PriceValidationResult } from "@/server/services/receptions";

const Loading = () => <FullPageLoader label="Chargement de l'onglet…" />;
const ProductList = dynamic(() => import("@/components/products/ProductList"), { loading: Loading });
const OrderList = dynamic(() => import("@/components/orders/OrderList"), { loading: Loading });
const ReceptionList = dynamic(() => import("@/components/reception/ReceptionList"), { loading: Loading });
const ManagementTabs = dynamic(() => import("@/components/management/ManagementTabs"), { loading: Loading });

type CatalogCollection = "categories" | "locations" | "suppliers" | "rayons" | "clients";

/** Champs produit envoyés au serveur (le stock n'est envoyé que s'il a été modifié volontairement). */
function toProductPatch(product: Partial<Product>, includeStock: boolean, newImage?: string) {
  const { id: _id, category: _c, subCategory: _s, updatedAt: _u, margin: _m, stock, image: _image, ...rest } = product;
  return {
    ...rest,
    ...(includeStock && stock !== undefined ? { stock } : {}),
    ...(newImage ? { image: newImage } : {}),
  };
}

async function downloadPriceChanges(result: PriceValidationResult | undefined) {
  if (!result?.priceChanges.length) return;
  const { downloadPriceChangesPdf } = await import("@/lib/pdf/receptions");
  await downloadPriceChangesPdf(result.reception, result.priceChanges);
}

export default function Dashboard() {
  const data = useData();
  const { userRole } = useAuth();
  const searchParams = useSearchParams();
  const { refresh } = data;

  // ------------------------------------------------------------ produits
  const handleAddProduct = useCallback(
    async (productData: ProductInput, newImage?: string, initialStock = 0): Promise<Product | undefined> => {
      const created = await runAction(
        () => api.post<Product>("/api/products", { ...productData, image: newImage ?? productData.image, stock: initialStock || productData.stock }),
        { success: "Produit créé.", error: "Création du produit impossible" },
      );
      if (created) await refresh.products();
      return created;
    },
    [refresh],
  );

  const handleUpdateProduct = useCallback(
    async (product: Product, newImage?: string, includeStock = false) => {
      const ok = await runAction(() => api.patch(`/api/products/${product.id}`, toProductPatch(product, includeStock, newImage)), {
        success: "Produit enregistré.",
        error: "Enregistrement du produit impossible",
      });
      if (ok) await refresh.products();
    },
    [refresh],
  );

  const handleUpdateProductDetails = useCallback(
    async (productId: string, updates: Partial<Product> & { movementType?: "adjustment" | "inventory" }) => {
      const { id: _i, category: _c, subCategory: _s, updatedAt: _u, margin: _m, ...patch } = updates;
      const ok = await runAction(() => api.patch(`/api/products/${productId}`, patch, { queueIfOffline: true }), {
        success: "Modifications enregistrées.",
        error: "Mise à jour impossible",
      });
      if (ok) await refresh.products();
    },
    [refresh],
  );

  const handleUpdateStock = useCallback(
    (productId: string, newStock: number, dlc?: string) => handleUpdateProductDetails(productId, { stock: newStock, ...(dlc !== undefined ? { dlc } : {}) }),
    [handleUpdateProductDetails],
  );

  const handleDeleteProduct = useCallback(
    async (productId: string) => {
      const ok = await runAction(() => api.del(`/api/products/${productId}`), { success: "Produit supprimé.", error: "Suppression impossible" });
      if (ok) await refresh.products();
    },
    [refresh],
  );

  const handleToggleProductStandby = useCallback(
    async (productId: string, isStandby: boolean) => {
      const ok = await runAction(() => api.patch(`/api/products/${productId}`, { isStandby }), {
        success: isStandby ? "Produit mis en stand-by." : "Produit réactivé.",
      });
      if (ok) await refresh.products();
    },
    [refresh],
  );

  const handleDemandProduct = useCallback(
    async (product: Product, quantity: number) => {
      const ok = await runAction(() => api.post(`/api/products/${product.id}/demand`, { quantity }), {
        success: `${product.name.toUpperCase()} ajouté au bon de demande fournisseur.`,
        error: "Demande impossible",
      });
      if (ok) await refresh.receptions();
    },
    [refresh],
  );

  // ------------------------------------------------------------ commandes
  const handleAddOrder = useCallback(
    async (items: Partial<OrderItem>[], status: OrderStatus, orderToUpdate?: Order, name?: string) => {
      const payload = { items, status, ...(name ? { name } : {}) };
      const ok = await runAction(
        () => (orderToUpdate ? api.patch(`/api/orders/${orderToUpdate.id}`, payload) : api.post("/api/orders", payload)),
        { success: status === "En attente" ? "Commande envoyée pour validation." : "Panier enregistré.", error: "Enregistrement de la commande impossible" },
      );
      if (ok) await refresh.orders();
    },
    [refresh],
  );

  const patchOrder = useCallback(
    async (orderId: string, patch: Record<string, unknown>, success?: string) => {
      const ok = await runAction(() => api.patch(`/api/orders/${orderId}`, patch), { success, error: "Mise à jour de la commande impossible" });
      if (ok) await refresh.orders();
      return ok;
    },
    [refresh],
  );

  const handleStatusChange = useCallback(
    (orderId: string, status: OrderStatus) => patchOrder(orderId, { status }, `Commande passée en « ${status} ».`),
    [patchOrder],
  );
  const handleUpdateOrderItems = useCallback((orderId: string, items: OrderItem[]) => patchOrder(orderId, { items }), [patchOrder]);
  const handleUpdateOrderNote = useCallback((orderId: string, note: string) => patchOrder(orderId, { note }, "Note enregistrée."), [patchOrder]);
  const handleUpdateOrderName = useCallback((orderId: string, name: string) => patchOrder(orderId, { name }, "Commande renommée."), [patchOrder]);
  const handleAcknowledgePartial = useCallback((orderId: string) => patchOrder(orderId, { isAcknowledged: true }), [patchOrder]);

  const handleArchiveOldOrders = useCallback(async () => {
    const result = await runAction(() => api.post<{ archived: number }>("/api/orders/archive", {}), { error: "Archivage impossible" });
    if (result) {
      await runAction(async () => result, {
        success: `${result.archived} commande(s) archivée(s). Elles restent consultables et comptent dans les statistiques.`,
      });
      await refresh.orders();
    }
  }, [refresh]);

  const handleDeleteOrder = useCallback(
    async (orderId: string) => {
      const ok = await runAction(() => api.del(`/api/orders/${orderId}`), { success: "Commande supprimée.", error: "Suppression impossible" });
      if (ok) await refresh.orders();
    },
    [refresh],
  );

  const handleAddToCart = useCallback(
    async (productId: string, quantity: number, orderAsUnits: boolean) => {
      const ok = await runAction(() => api.post("/api/orders/cart", { productId, quantity, orderAsUnits }), {
        success: quantity > 0 ? "Panier mis à jour." : "Produit retiré du panier.",
        error: "Ajout au panier impossible",
      });
      if (ok) await refresh.orders();
    },
    [refresh],
  );

  const handleReportItem = useCallback(
    async (order: Order, item: OrderItem) => {
      const ok = await runAction(() => api.post(`/api/orders/${order.id}/report`, { productId: item.productId, orderAsUnits: item.orderAsUnits }), {
        success: `${item.productName} reporté vers le panier.`,
      });
      if (ok) await refresh.orders();
    },
    [refresh],
  );

  const handleSaveClientCustomPrices = useCallback(
    async (clientId: string, prices: Record<string, number>) => {
      const ok = await runAction(() => api.post(`/api/clients/${clientId}/prices`, { prices }), { error: "Prix client non enregistrés" });
      if (ok) await refresh.clients();
    },
    [refresh],
  );

  // ------------------------------------------------------------ catalogue & clients
  const handleManageGeneric = useCallback(
    async (action: "add" | "delete" | "update" | "updateGroups", collection: CatalogCollection, payload: Record<string, unknown>) => {
      const base = collection === "clients" ? "/api/clients" : `/api/catalog/${collection}`;
      const { id, ...body } = payload as { id?: string } & Record<string, unknown>;
      const labels = { add: "Ajouté.", update: "Enregistré.", updateGroups: "Groupes enregistrés.", delete: "Supprimé." };
      const ok = await runAction(
        () => {
          if (action === "add") return api.post(base, body);
          if (action === "delete") return api.del(`${base}/${id}`);
          return api.patch(`${base}/${id}`, body);
        },
        { success: labels[action], error: "Opération impossible" },
      );
      if (ok) await (collection === "clients" ? refresh.clients() : refresh.catalog());
      return ok;
    },
    [refresh],
  );

  const handleAddClient = useCallback(
    (client: Omit<Client, "id" | "customPrices">) => handleManageGeneric("add", "clients", client as Record<string, unknown>),
    [handleManageGeneric],
  );

  // ------------------------------------------------------------ réceptions
  const handlePriceValidation = useCallback(
    async (reception: Reception) => {
      const result = await runAction(() => api.post<PriceValidationResult>(`/api/receptions/${reception.id}/validate-prices`, {}), {
        success: "Prix validés : réception prête à être préparée.",
        error: "Validation des prix impossible",
      });
      await downloadPriceChanges(result);
      if (result) await refresh.receptions();
    },
    [refresh],
  );

  const handleAddReception = useCallback(
    async (items: ReceptionItem[], status: ReceptionStatus, receptionToUpdate?: Reception, name?: string, note?: string) => {
      const payload = { items, status, name, note };
      const result = await runAction(
        () =>
          receptionToUpdate
            ? api.patch<PriceValidationResult>(`/api/receptions/${receptionToUpdate.id}`, payload)
            : api.post<PriceValidationResult>("/api/receptions", payload),
        { success: "Réception enregistrée.", error: "Enregistrement de la réception impossible" },
      );
      await downloadPriceChanges(result);
      if (result) await refresh.receptions();
    },
    [refresh],
  );

  const handleFinalizeReception = useCallback(
    async (reception: Reception, items: ReceptionItem[]) => {
      const ok = await runAction(() => api.post(`/api/receptions/${reception.id}/finalize`, { items }), {
        success: "Réception validée : stock mis à jour.",
        error: "Validation de la réception impossible",
      });
      if (ok) await refresh.receptions();
    },
    [refresh],
  );

  const handleCancelReception = useCallback(
    async (reception: Reception) => {
      const ok = await runAction(() => api.post(`/api/receptions/${reception.id}/cancel`, {}), {
        success: "Réception annulée : stock rétabli.",
        error: "Annulation impossible",
      });
      if (ok) await refresh.receptions();
    },
    [refresh],
  );

  const handleReceptionStatusChange = useCallback(
    async (receptionId: string, status: ReceptionStatus) => {
      const ok = await runAction(() => api.patch(`/api/receptions/${receptionId}`, { status }), { success: `Réception passée en « ${status} ».` });
      if (ok) await refresh.receptions();
    },
    [refresh],
  );

  const handleDeleteReception = useCallback(
    async (receptionId: string) => {
      const ok = await runAction(() => api.del(`/api/receptions/${receptionId}`), { success: "Réception supprimée.", error: "Suppression impossible" });
      if (ok) await refresh.receptions();
    },
    [refresh],
  );

  // ------------------------------------------------------------ alertes de stock
  const handleSaveStockAlert = useCallback(
    async (alert: Omit<StockAlert, "id" | "date" | "creator" | "status">, alertId?: string) => {
      const ok = await runAction(() => (alertId ? api.patch(`/api/stock-alerts/${alertId}`, alert) : api.post("/api/stock-alerts", alert)), {
        success: "Alerte enregistrée.",
      });
      if (ok) await refresh.alerts();
    },
    [refresh],
  );

  const handleResolveStockAlert = useCallback(
    async (alertId: string, items: { productId: string; stockMagasin: number; stockReserve: number }[]) => {
      const ok = await runAction(() => api.post(`/api/stock-alerts/${alertId}/resolve`, { items }), {
        success: "Alerte clôturée, stocks mis à jour.",
        error: "Clôture impossible",
      });
      if (ok) await refresh.alerts();
    },
    [refresh],
  );

  const handleDeleteStockAlert = useCallback(
    async (alertId: string) => {
      const ok = await runAction(() => api.del(`/api/stock-alerts/${alertId}`), { success: "Alerte supprimée." });
      if (ok) await refresh.alerts();
    },
    [refresh],
  );

  // ------------------------------------------------------------ onglets
  const demandedQuantities = useMemo(() => {
    const map = new Map<string, number>();
    for (const reception of data.receptions) {
      if (reception.status !== "Demande") continue;
      for (const item of reception.items) map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
    }
    return map;
  }, [data.receptions]);

  const availableTabs = useMemo(
    () =>
      [
        { id: "products", label: "Produits", roles: ["Patron", "Magasin", "Dépôt", "Caucri"] },
        { id: "orders", label: "Commandes", roles: ["Patron", "Magasin", "Dépôt", "Caucri"] },
        { id: "reception", label: "Réception", roles: ["Patron", "Dépôt", "Caucri"] },
        { id: "management", label: "Gestion", roles: ["Patron"] },
      ].filter((tab) => tab.roles.includes(userRole)),
    [userRole],
  );

  const tabFromUrl = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState(() =>
    tabFromUrl && availableTabs.some((t) => t.id === tabFromUrl) ? tabFromUrl : availableTabs[0]?.id ?? "products",
  );
  useEffect(() => {
    if (tabFromUrl && availableTabs.some((t) => t.id === tabFromUrl)) setActiveTab(tabFromUrl);
  }, [tabFromUrl, availableTabs]);

  // Onglets déjà ouverts : gardés en mémoire (masqués) pour revenir sans tout recalculer.
  const [visited, setVisited] = useState<string[]>([]);
  useEffect(() => {
    setVisited((prev) => (prev.includes(activeTab) ? prev : [...prev, activeTab]));
  }, [activeTab]);
  const keep = (tab: string) => visited.includes(tab) || tab === activeTab;

  if (data.isLoading) return <FullPageLoader label="Chargement des données…" />;

  return (
    <div className="container mx-auto p-3 sm:p-6 lg:p-8">
      <Tabs value={activeTab} className="w-full">

        <TabsContent value="products" forceMount className="mt-0 data-[state=inactive]:hidden">
          {keep("products") && (
          <ProductList
            products={data.products}
            orders={data.orders}
            categories={data.categories}
            locations={data.locations}
            suppliers={data.suppliers}
            rayons={data.rayons}
            receptions={data.receptions}
            stockAlerts={data.stockAlerts}
            settings={data.settings}
            productStats={data.productStats}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onUpdateStock={handleUpdateStock}
            onUpdateProductDetails={handleUpdateProductDetails}
            onAddToCart={handleAddToCart}
            onToggleStandby={handleToggleProductStandby}
            onDemandProduct={handleDemandProduct}
            demandedQuantities={demandedQuantities}
            onSaveStockAlert={handleSaveStockAlert}
            onResolveStockAlert={handleResolveStockAlert}
            onDeleteStockAlert={handleDeleteStockAlert}
          />
          )}
        </TabsContent>

        <TabsContent value="orders" forceMount className="mt-0 data-[state=inactive]:hidden">
          {keep("orders") && (
          <OrderList
            orders={data.orders}
            products={data.products}
            categories={data.categories}
            locations={data.locations}
            suppliers={data.suppliers}
            rayons={data.rayons}
            clients={data.clients}
            settings={data.settings}
            onStatusChange={handleStatusChange}
            onAddOrder={handleAddOrder}
            onUpdateOrderItems={handleUpdateOrderItems}
            onUpdateOrderNote={handleUpdateOrderNote}
            onUpdateOrderName={handleUpdateOrderName}
            onAcknowledgePartial={handleAcknowledgePartial}
            onArchiveOldOrders={handleArchiveOldOrders}
            onDeleteOrder={handleDeleteOrder}
            onAddClient={handleAddClient}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onUpdateProductDetails={handleUpdateProductDetails}
            onDeleteProduct={handleDeleteProduct}
            onSaveClientCustomPrices={handleSaveClientCustomPrices}
            onReportItem={handleReportItem}
            onDemandProduct={handleDemandProduct}
          />
          )}
        </TabsContent>

        <TabsContent value="reception" forceMount className="mt-0 data-[state=inactive]:hidden">
          {keep("reception") && (
          <ReceptionList
            receptions={data.receptions}
            products={data.products}
            suppliers={data.suppliers}
            locations={data.locations}
            categories={data.categories}
            rayons={data.rayons}
            orders={data.orders}
            onAddReception={handleAddReception}
            onPriceValidation={handlePriceValidation}
            onFinalizeReception={handleFinalizeReception}
            onCancelReception={handleCancelReception}
            onReceptionStatusChange={handleReceptionStatusChange}
            onDeleteReception={handleDeleteReception}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onAddProduct={handleAddProduct}
            onDemandProduct={handleDemandProduct}
            onAddToCart={handleAddToCart}
          />
          )}
        </TabsContent>

        <TabsContent value="management" forceMount className="mt-0 data-[state=inactive]:hidden">
          {keep("management") && (
          <ManagementTabs
            categories={data.categories}
            locations={data.locations}
            suppliers={data.suppliers}
            rayons={data.rayons}
            clients={data.clients}
            onManage={handleManageGeneric}
            receptions={data.receptions}
            products={data.products}
            onUpdateProduct={handleUpdateProduct}
            onUpdateProductDetails={handleUpdateProductDetails}
            onDeleteProduct={handleDeleteProduct}
          />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
