"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { Archive, ArrowUpFromLine, Download, Loader2, Plus, Search, X } from "lucide-react";
import type { AppSettings, Category, Client, Location, Order, OrderItem, OrderStatus, Product, ProductInput, Rayon, Supplier } from "@/lib/types";
import { fetcher } from "@/lib/api";
import { runAction } from "@/lib/action";
import { normalizeString } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import OrderCard from "./OrderCard";
import OrderRequestForm from "./OrderRequestForm";
import QuickStockOutDialog from "./QuickStockOutDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type OrderListProps = {
  /** Après une sortie de stock rapide. */
  onStockMoved?: () => void;
  orders: Order[];
  products: Product[];
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: Rayon[];
  clients: Client[];
  settings: AppSettings;
  onStatusChange: (orderId: string, status: OrderStatus) => void;
  /** Renvoie vrai si la commande est enregistrée (ou mise en file d'attente hors ligne). */
  onAddOrder: (items: Partial<OrderItem>[], status: OrderStatus, orderToUpdate?: Order, name?: string) => Promise<boolean>;
  onUpdateOrderItems: (orderId: string, items: OrderItem[]) => void;
  onUpdateOrderNote: (orderId: string, newNote: string) => void;
  onUpdateOrderName: (orderId: string, newName: string) => void;
  onAcknowledgePartial: (orderId: string) => void;
  onArchiveOldOrders: () => void;
  onDeleteOrder: (orderId: string) => void;
  onAddClient: (client: Omit<Client, "id" | "customPrices">) => void;
  onAddProduct: (product: ProductInput, newImage?: string, initialStock?: number) => Promise<Product | undefined>;
  onUpdateProductDetails: (productId: string, updates: Partial<Product>) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  onSaveClientCustomPrices: (clientId: string, customPrices: { [productId: string]: number }) => void;
  onReportItem: (currentOrder: Order, itemToReport: OrderItem) => void;
  onDemandProduct: (product: Product, quantity: number) => void;
};

const ALL_TABS: OrderStatus[] = ["Panier", "En attente", "Validé", "Refusé", "Livré"];
const DEPOT_TABS: OrderStatus[] = ["Validé", "Livré"];

const isCaucriOrder = (o: Order) => o.requesterRole === "Caucri" || o.requester === "Caucri" || !!o.name?.startsWith("Caucri -");

function DownloadDialog({ orders, onClose }: { orders: Order[]; onClose: () => void }) {
  const [searchTerm, setSearchTerm] = useState("");
  const matching = useMemo(() => {
    const term = normalizeString(searchTerm.trim());
    return term ? orders.filter((o) => normalizeString(o.name ?? "").includes(term)) : [];
  }, [orders, searchTerm]);

  const download = async (separate: boolean) => {
    const ok = await runAction(
      async () => {
        const { downloadOrdersSummaryPdf } = await import("@/lib/pdf/orders");
        await downloadOrdersSummaryPdf(matching, `Commandes ${searchTerm}`, separate);
        return true;
      },
      { error: "Génération du PDF impossible" },
    );
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Télécharger les commandes livrées</DialogTitle>
          <DialogDescription>Filtrez par nom de commande. {searchTerm && `${matching.length} commande(s) trouvée(s).`}</DialogDescription>
        </DialogHeader>
        <Input placeholder="Nom de commande…" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} autoFocus />
        <DialogFooter className="gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button onClick={() => download(true)} disabled={!matching.length}>PDF individuels</Button>
          <Button onClick={() => download(false)} disabled={!matching.length}>PDF condensé</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function OrderList(props: OrderListProps) {
  const { orders, products, categories, locations, suppliers, rayons, settings, onAddOrder, onArchiveOldOrders } = props;
  const { userRole } = useAuth();
  const TABS = userRole === "Dépôt" ? DEPOT_TABS : ALL_TABS;
  const searchParams = useSearchParams();
  const [quickOutOpen, setQuickOutOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<OrderStatus>(() => {
    const fromUrl = searchParams.get("orderStatus") as OrderStatus | null;
    return fromUrl && TABS.includes(fromUrl) ? fromUrl : TABS[0];
  });
  const [deliveredSearch, setDeliveredSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [isOrderFormOpen, setIsOrderFormOpen] = useState(false);
  const [orderToEdit, setOrderToEdit] = useState<Order | null>(null);
  const [isDownloadDialogOpen, setIsDownloadDialogOpen] = useState(false);

  useEffect(() => {
    const fromUrl = searchParams.get("orderStatus") as OrderStatus | null;
    if (fromUrl && TABS.includes(fromUrl)) setActiveTab(fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Les commandes archivées ne sont chargées qu'à la demande.
  const archived = useSWR<Order[]>(showArchived ? "/api/orders?archived=1" : null, fetcher);
  const source = showArchived && archived.data ? archived.data : orders;

  const filteredOrders = useMemo(() => {
    let list = source;
    if (userRole === "Dépôt") list = list.filter((o) => o.status === "Validé" || o.status === "Livré");
    else if (userRole === "Caucri") list = list.filter(isCaucriOrder);
    list = list.filter((o) => o.status === activeTab);
    const dateOf = (o: Order) =>
      new Date(activeTab === "Validé" ? o.validationDate ?? o.date : activeTab === "Livré" ? o.deliveredAt ?? o.date : o.date).getTime();
    list = [...list].sort((a, b) => dateOf(b) - dateOf(a));
    const term = normalizeString(deliveredSearch.trim());
    if (activeTab === "Livré" && term.length >= 2) {
      list = list.filter((o) => normalizeString(`${o.name ?? ""} ${o.number ?? ""} ${o.requester}`).includes(term));
    }
    return list;
  }, [source, userRole, activeTab, deliveredSearch]);

  const counts = useMemo(() => {
    const map = new Map<OrderStatus, number>();
    for (const o of orders) {
      if (userRole === "Caucri" && !isCaucriOrder(o)) continue;
      map.set(o.status, (map.get(o.status) ?? 0) + 1);
    }
    return map;
  }, [orders, userRole]);

  const openOrderForm = (order?: Order) => {
    setOrderToEdit(order ?? null);
    setIsOrderFormOpen(true);
  };

  const handleSaveOrder = (items: Partial<OrderItem>[], status: OrderStatus, orderToUpdate?: Order) => {
    let name: string | undefined;
    if (userRole === "Caucri" && !orderToUpdate) name = `Caucri - ${orders.filter(isCaucriOrder).length + 1}`;
    return onAddOrder(items, status, orderToUpdate, name);
  };

  const canCreateOrder = userRole === "Patron" || userRole === "Magasin" || userRole === "Caucri";

  return (
    <div className="space-y-6">
      <QuickStockOutDialog open={quickOutOpen} onOpenChange={setQuickOutOpen} products={products} clients={props.clients} onDone={() => props.onStockMoved?.()} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-semibold">Bons de commande</h2>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" className="border-orange-300 text-orange-800 hover:bg-orange-50" onClick={() => setQuickOutOpen(true)}>
            <ArrowUpFromLine className="mr-2 h-4 w-4" /> Sortie rapide
          </Button>
          {activeTab === "Livré" && userRole === "Patron" && (
            <>
              <Button variant="outline" onClick={() => setIsDownloadDialogOpen(true)}>
                <Download className="mr-2 h-4 w-4" /> Télécharger
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline">
                    <Archive className="mr-2 h-4 w-4" /> Archiver les anciennes
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Archiver les commandes livrées ?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Les commandes livrées ou refusées depuis plus de {settings.archiveAfterDays} jours sortent des listes. Rien n&apos;est
                      supprimé : elles restent consultables et comptent toujours dans les statistiques. L&apos;archivage se fait aussi
                      automatiquement.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                    <AlertDialogAction onClick={onArchiveOldOrders}>Archiver</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          )}
          {canCreateOrder && (
            <Button onClick={() => openOrderForm()}>
              <Plus className="mr-2 h-4 w-4" /> Bon de commande
            </Button>
          )}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as OrderStatus)}>
        <TabsList className="grid h-auto w-full" style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}>
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab} className="gap-1 px-1 text-xs sm:text-sm">
              <span className="truncate">{tab}</span>
              {!!counts.get(tab) && <span className="rounded-full bg-muted-foreground/15 px-1.5 text-xs tabular-nums">{counts.get(tab)}</span>}
            </TabsTrigger>
          ))}
        </TabsList>
        {activeTab === "Livré" && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Switch id="show-archived" checked={showArchived} onCheckedChange={setShowArchived} />
              <Label htmlFor="show-archived">Inclure les archives</Label>
              {showArchived && archived.isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-label="Chargement des archives" />}
            </div>
            <div className="relative w-full md:w-1/3">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={deliveredSearch} onChange={(e) => setDeliveredSearch(e.target.value)} placeholder="Nom, numéro ou demandeur…" className="pl-9 pr-8" />
              {deliveredSearch && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
                  onClick={() => setDeliveredSearch("")}
                  aria-label="Effacer la recherche"
                >
                  <X className="h-3 w-3" />
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="mt-4">
          {filteredOrders.length > 0 ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {filteredOrders.map((order) => (
                <OrderCard key={order.id} {...props} order={order} onEditOrder={openOrderForm} />
              ))}
            </div>
          ) : (
            <p className="py-10 text-center text-muted-foreground">Aucune commande dans cet état.</p>
          )}
        </div>
      </Tabs>

      <OrderRequestForm
        isOpen={isOrderFormOpen}
        setIsOpen={setIsOrderFormOpen}
        products={products}
        categories={categories}
        rayons={rayons}
        locations={locations}
        suppliers={suppliers}
        orderToEdit={orderToEdit}
        onSave={handleSaveOrder}
        onUpdateProduct={props.onUpdateProduct}
        onDeleteProduct={props.onDeleteProduct}
        onDemandProduct={props.onDemandProduct}
        onAddProduct={props.onAddProduct}
      />
      {isDownloadDialogOpen && userRole === "Patron" && (
        <DownloadDialog orders={source.filter((o) => o.status === "Livré")} onClose={() => setIsDownloadDialogOpen(false)} />
      )}
    </div>
  );
}
