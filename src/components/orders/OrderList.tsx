
"use client";

import { useState, useMemo, useEffect } from "react";
import type { Order, OrderStatus, Product, Category, OrderItem, Location, Rayon, Supplier, Client, ReceptionItem, ReceptionStatus, Reception } from "@/lib/types";
import OrderCard from "./OrderCard";
import { Button } from "@/components/ui/button";
import { Plus, Trash, FileText, Search, X, Download } from "lucide-react";
import { Input } from "@/components/ui/input";
import OrderRequestForm from "./OrderRequestForm";
import ReceptionForm from "../reception/ReceptionForm";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import jsPDF from "jspdf";
import "jspdf-autotable";
import { getPriceHT } from "@/lib/utils";
import { useSearchParams } from "next/navigation";

type OrderListProps = {
  orders: Order[];
  products: Product[];
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: Rayon[];
  clients: Client[];
  receptions: Reception[];
  onStatusChange: (orderId: string, status: OrderStatus) => void;
  onAddOrder: (items: Omit<OrderItem, 'quantity'>[], status: OrderStatus, orderToUpdate?: Order, name?: string) => void;
  onAddReception: (items: ReceptionItem[], status: ReceptionStatus, receptionToUpdate?: Reception) => void;
  onUpdateOrderDetails: (order: Order, items: OrderItem[]) => void;
  onUpdateOrderItems: (orderId: string, items: OrderItem[]) => void;
  onUpdateOrderNote: (orderId: string, newNote: string) => void;
  onUpdateOrderName: (orderId: string, newName: string) => void;
  onAcknowledgePartial: (orderId: string) => void;
  onDeleteOldOrders: () => void;
  onDeleteRefusedOrder: (orderId: string) => void;
  onAddClient: (client: Omit<Client, 'id' | 'customPrices'>) => void;
  onUpdateProductDetails: (productId: string, updates: Partial<Product>) => void;
  onUpdateProductMargin: (productId: string, newMargin: number) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  onSaveClientCustomPrices: (clientId: string, customPrices: { [productId: string]: number }) => void;
  onReportItem: (currentOrder: Order, itemToReport: OrderItem) => void;
  onDemandProduct: (product: Product, quantity: number) => void;
};

const ALL_TABS: OrderStatus[] = ['Panier', 'En attente', 'Validé', 'Refusé', 'Livré'];
const DEPOT_TABS: OrderStatus[] = ['Validé', 'Livré'];
const CAUCRI_TABS: OrderStatus[] = ['Panier', 'En attente', 'Validé', 'Refusé', 'Livré'];

function DownloadDialog({ orders, products, clients, onClose }: { orders: Order[], products: Product[], clients: Client[], onClose: () => void }) {
    const [searchTerm, setSearchTerm] = useState("");

    const generateSinglePdf = (order: Order, client: Client | null) => {
        const doc = new jsPDF();
        // PDF generation logic from OrderCard, adapted
        // This is a simplified version for brevity
        doc.text(`Bon de Commande #${order.id.slice(0, 5)}`, 10, 10);
        doc.text(`Client: ${client?.name || order.requester}`, 10, 20);
        (doc as any).autoTable({
            startY: 30,
            head: [['Produit', 'Quantité']],
            body: order.items.map(item => [item.productName.toUpperCase(), item.originalQuantity]),
        });
        return doc;
    };

    const handleDownloadIndividual = () => {
        const matchingOrders = orders.filter(o => o.name?.toLowerCase().includes(searchTerm.toLowerCase()));
        matchingOrders.forEach(order => {
            const client = clients.find(c => c.id === order.clientId);
            const doc = generateSinglePdf(order, client || null);
            doc.save(`commande_${order.name || order.id.slice(0,5)}.pdf`);
        });
        onClose();
    };

    const handleDownloadSummary = () => {
        const matchingOrders = orders.filter(o => o.name?.toLowerCase().includes(searchTerm.toLowerCase()));
        const doc = new jsPDF();
        doc.text(`Condensé de commandes (${searchTerm})`, 10, 10);
        let y = 20;

        matchingOrders.forEach(order => {
            if (y > 270) { doc.addPage(); y = 10; }
            doc.setFontSize(12);
            doc.text(`Commande: ${order.name || order.id.slice(0,5)}`, 10, y);
            y += 5;
            (doc as any).autoTable({
                startY: y,
                head: [['Produit', 'Quantité']],
                body: order.items.map(item => [item.productName.toUpperCase(), item.originalQuantity]),
            });
            y = (doc as any).lastAutoTable.finalY + 10;
        });

        doc.save(`condense_commandes_${searchTerm}.pdf`);
        onClose();
    };

    return (
        <Dialog open={true} onOpenChange={onClose}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Télécharger les commandes</DialogTitle>
                    <DialogDescription>
                        Entrez un terme pour filtrer les commandes à télécharger.
                    </DialogDescription>
                </DialogHeader>
                <div className="py-4">
                    <Input 
                        placeholder="Filtrer par nom de commande..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                <DialogFooter>
                    <Button variant="secondary" onClick={onClose}>Annuler</Button>
                    <Button onClick={handleDownloadIndividual} disabled={!searchTerm}>PDFs Individuels</Button>
                    <Button onClick={handleDownloadSummary} disabled={!searchTerm}>Télécharger le Condensé</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export default function OrderList({
  orders,
  products,
  categories,
  locations,
  suppliers,
  rayons,
  clients,
  receptions,
  onStatusChange,
  onAddOrder,
  onAddReception,
  onUpdateOrderDetails,
  onUpdateOrderItems,
  onUpdateOrderNote,
  onUpdateOrderName,
  onAcknowledgePartial,
  onDeleteOldOrders,
  onDeleteRefusedOrder,
  onAddClient,
  onUpdateProductDetails,
  onUpdateProductMargin,
  onUpdateProduct,
  onDeleteProduct,
  onSaveClientCustomPrices,
  onReportItem,
  onDemandProduct,
}: OrderListProps) {
  const { userRole } = useAuth();
  const TABS = userRole === 'Dépôt' ? DEPOT_TABS : (userRole === 'Caucri' ? CAUCRI_TABS : ALL_TABS);
  
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<OrderStatus>(() => {
    const tabFromUrl = searchParams.get('orderStatus') as OrderStatus;
    return tabFromUrl && TABS.includes(tabFromUrl) ? tabFromUrl : TABS[0];
  });
  const [deliveredSearch, setDeliveredSearch] = useState("");
  const [isOrderFormOpen, setIsOrderFormOpen] = useState(false);
  const [orderToEdit, setOrderToEdit] = useState<Order | null>(null);
  const [isDownloadDialogOpen, setIsDownloadDialogOpen] = useState(false);

  useEffect(() => {
    const tabFromUrl = searchParams.get('orderStatus') as OrderStatus;
    if (tabFromUrl && TABS.includes(tabFromUrl)) {
        setActiveTab(tabFromUrl);
    }
  }, [searchParams, TABS]);

  useEffect(() => {
    if (activeTab !== 'Livré') {
      setDeliveredSearch("");
    }
  }, [activeTab]);

  const filteredOrders = useMemo(() => {
    let userOrders: Order[];

    if (userRole === 'Dépôt') {
        userOrders = orders.filter(o => o.status === 'Validé' || o.status === 'Livré');
    } else if (userRole === 'Caucri') {
        userOrders = orders.filter(o => o.requester === 'Caucri' || o.name?.startsWith('Caucri -'));
    } else {
        userOrders = orders;
    }

    let tabOrders = userOrders.filter(order => order.status === activeTab);
    
    tabOrders = tabOrders.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    
    if (activeTab === 'Validé') {
      tabOrders = tabOrders.sort((a, b) => new Date(b.validationDate || b.date).getTime() - new Date(a.validationDate || a.date).getTime());
    }
    
    const trimmedSearch = deliveredSearch.trim();
    if (activeTab === 'Livré' && trimmedSearch.length >= 3) {
      const normalized = trimmedSearch.toLowerCase();
      tabOrders = tabOrders.filter(order => order.name?.toLowerCase().includes(normalized));
    }
    return tabOrders;
  }, [orders, userRole, activeTab, deliveredSearch]);

  const handleOpenOrderForm = (order?: Order) => {
    setOrderToEdit(order || null);
    setIsOrderFormOpen(true);
  }
  
  const handleSaveOrder = (items: Omit<OrderItem, 'quantity'>[], status: OrderStatus, orderToUpdate?: Order) => {
    let name;
    if (userRole === 'Caucri' && !orderToUpdate) {
        const caucriOrdersCount = orders.filter(o => o.requester === 'Caucri' || o.name?.startsWith('Caucri -')).length;
        name = `Caucri - ${caucriOrdersCount + 1}`;
    }
    onAddOrder(items, status, orderToUpdate, name);
  };
  
  const canCreateOrder = userRole === 'Patron' || userRole === 'Magasin' || userRole === 'Caucri';

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-semibold">Bons de commande</h2>
        <div className="flex gap-2 flex-wrap justify-end">
            {activeTab === 'Livré' && userRole === 'Patron' && (
                <>
                  <Button variant="outline" onClick={() => setIsDownloadDialogOpen(true)}>
                    <Download className="mr-2 h-4 w-4" /> Télécharger
                  </Button>
                  <AlertDialog>
                      <AlertDialogTrigger asChild>
                          <Button variant="destructive"><Trash className="mr-2 h-4 w-4" /> Purger</Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                          <AlertDialogHeader><AlertDialogTitle>Purger les anciennes commandes ?</AlertDialogTitle><AlertDialogDescription>Toutes les commandes livrées il y a plus de 2 semaines seront supprimées définitivement.</AlertDialogDescription></AlertDialogHeader>
                          <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={onDeleteOldOrders}>Confirmer la purge</AlertDialogAction></AlertDialogFooter>
                      </AlertDialogContent>
                  </AlertDialog>
                </>
            )}
            {canCreateOrder && (
              <Button onClick={() => handleOpenOrderForm()}>
                  <Plus className="mr-2 h-4 w-4" /> Bon de commande
              </Button>
            )}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as OrderStatus)}>
        <TabsList className={`grid w-full ${TABS.length === 5 ? 'grid-cols-5' : 'grid-cols-2'}`}>
          {TABS.map(tab => (
            <TabsTrigger key={tab} value={tab}>{tab}</TabsTrigger>
          ))}
        </TabsList>
        {activeTab === 'Livré' && (
          <div className="mt-4 flex justify-end">
            <div className="relative w-full md:w-1/3">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={deliveredSearch}
                onChange={(e) => setDeliveredSearch(e.target.value)}
                placeholder="Rechercher par nom (3+ caractères)..."
                className="pl-9 pr-8"
              />
              {deliveredSearch && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7"
                  onClick={() => setDeliveredSearch("")}
                >
                  <X className="h-3 w-3" />
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="mt-6">
            {filteredOrders.length > 0 ? (
                <div className="space-y-4">
                {filteredOrders.map((order) => (
                    <OrderCard
                        key={order.id}
                        order={order}
                        products={products}
                        categories={categories}
                        locations={locations}
                        suppliers={suppliers}
                        rayons={rayons}
                        clients={clients}
                        onStatusChange={onStatusChange}
                        onEditOrder={handleOpenOrderForm}
                        onUpdateOrderDetails={onUpdateOrderDetails}
                        onUpdateOrderItems={onUpdateOrderItems}
                        onUpdateOrderNote={onUpdateOrderNote}
                        onUpdateOrderName={onUpdateOrderName}
                        onAcknowledgePartial={onAcknowledgePartial}
                        onDeleteRefusedOrder={onDeleteRefusedOrder}
                        onAddClient={onAddClient}
                        onUpdateProductDetails={onUpdateProductDetails}
                        onUpdateProductMargin={onUpdateProductMargin}
                        onUpdateProduct={onUpdateProduct}
                        onDeleteProduct={onDeleteProduct}
                        onSaveClientCustomPrices={onSaveClientCustomPrices}
                        onReportItem={onReportItem}
                        onDemandProduct={onDemandProduct}
                    />
                ))}
                </div>
            ) : (
                <p className="text-center text-muted-foreground py-10">Aucune commande dans cet état.</p>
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
        onUpdateProduct={onUpdateProduct}
        onDeleteProduct={onDeleteProduct}
        onDemandProduct={onDemandProduct}
        onAddProduct={() => {}}
      />
      {isDownloadDialogOpen && userRole === 'Patron' && (
        <DownloadDialog
            orders={orders.filter(o => o.status === 'Livré')}
            products={products}
            clients={clients}
            onClose={() => setIsDownloadDialogOpen(false)}
        />
      )}
    </div>
  );
}
