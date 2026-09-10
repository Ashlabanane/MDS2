

"use client";

import { useState, useMemo } from "react";
import type { Order, Product, OrderItem } from "@/lib/types";
import Image from "next/image";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Check } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";


type OrderDetailsDialogProps = {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  order: Order;
  products: Product[];
  onAcknowledgePartial: (orderId: string) => void;
};


export default function OrderDetailsDialog({
  isOpen,
  setIsOpen,
  order,
  products,
  onAcknowledgePartial,
}: OrderDetailsDialogProps) {
    const { deliveredItems, partialItems } = useMemo(() => {
        if (order.status !== 'Livré') return { deliveredItems: [], partialItems: [] };
        const delivered: (OrderItem & { product?: Product })[] = [];
        const partial: (OrderItem & { product?: Product })[] = [];

        order.items.forEach(item => {
            const product = products.find(p => p.id === item.productId);
            const deliveredQty = item.deliveredQuantity ?? item.originalQuantity;
            if (deliveredQty >= item.originalQuantity) {
                delivered.push({ ...item, product });
            } else {
                partial.push({ ...item, product });
            }
        });
        return { deliveredItems: delivered, partialItems: partial };
    }, [order, products]);

    const handleAckAndClose = () => {
        onAcknowledgePartial(order.id);
        setIsOpen(false);
    }
    
    const renderProductRow = (item: OrderItem, product: Product) => {
        const isPartial = (item.deliveredQuantity ?? item.originalQuantity) < item.originalQuantity;
        const rowBgClass = isPartial ? 'bg-orange-100 dark:bg-orange-900/50' : 'bg-background';

        return (
             <div key={item.productId} className={`flex items-center gap-4 p-2 rounded-md transition-colors text-sm border ${rowBgClass}`}>
                <Image 
                    src={product.image}
                    alt={product.name}
                    width={40}
                    height={40}
                    className="rounded-md object-cover aspect-square"
                />
                <div className="flex-grow">
                    <p className="font-semibold">{product.name.toUpperCase()}</p>
                    <p className="text-sm text-muted-foreground">
                        Qté demandée: <span className="font-semibold text-foreground">{item.originalQuantity}</span>
                        {product.isPack && (
                            <span> {item.orderAsUnits ? 'unité(s)' : `pack(s) de ${product.packQuantity}`}</span>
                        )}
                        <span className={isPartial ? 'text-orange-600' : 'text-green-600'}>
                            , Livré: <span className="font-semibold">{item.deliveredQuantity !== undefined ? item.deliveredQuantity : item.originalQuantity}</span>
                        </span>
                    </p>
                </div>
            </div>
        )
    };

    const renderDeliveredContent = () => (
      <div className="flex-grow min-h-0 flex flex-col mt-4 overflow-y-auto">
        <Tabs defaultValue="partial" className="w-full flex-grow flex flex-col min-h-0">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="partial">Partiels / Manquants ({partialItems.length})</TabsTrigger>
            <TabsTrigger value="delivered">Livrés ({deliveredItems.length})</TabsTrigger>
          </TabsList>
          <TabsContent value="partial" className="flex-grow min-h-0 mt-2 overflow-y-auto">
            <div className="space-y-2 pr-4">
              {partialItems.length > 0 ? (
                partialItems.map(item => item.product && renderProductRow(item, item.product))
              ) : (
                <p className="text-center text-muted-foreground py-10">Aucun produit partiellement livré.</p>
              )}
            </div>
          </TabsContent>
          <TabsContent value="delivered" className="flex-grow min-h-0 mt-2 overflow-y-auto">
            <div className="space-y-2 pr-4">
              {deliveredItems.length > 0 ? (
                deliveredItems.map(item => item.product && renderProductRow(item, item.product))
              ) : (
                <p className="text-center text-muted-foreground py-10">Aucun produit entièrement livré.</p>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    );


  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && setIsOpen(false)}>
      <DialogContent className="max-w-3xl h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Détails de la commande {order.name ? order.name.toUpperCase() : `#${order.id.slice(0, 5)}`}</DialogTitle>
           {order.status === 'Livré' && (
             <DialogDescription>
                Résumé de la livraison. Demandé par {order.requester}.
            </DialogDescription>
           )}
        </DialogHeader>
       
       {order.status === 'Livré' ? renderDeliveredContent() : <p>Cette vue est pour les commandes livrées.</p>}

        <DialogFooter className="pt-4 flex justify-between">
            <div>
                 {order.isPartial && !order.isAcknowledged && order.status === 'Livré' ? (
                     <Button onClick={handleAckAndClose}>
                        <Check className="mr-2 h-4 w-4"/> Marquer comme traité
                     </Button>
                ) : null}
            </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

    