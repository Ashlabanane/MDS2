

"use client";

import type { Product, OrderItem } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Minus, ZoomIn } from "lucide-react";
import { ScrollArea } from "../ui/scroll-area";
import Image from "next/image";
import { Badge } from "../ui/badge";

type OrderRequestItemsProps = {
  items: Omit<OrderItem, 'productName' | 'quantity'>[];
  products: Product[];
  onQuantityChange: (productId: string, quantity: number | string, asUnits: boolean) => void;
  onRemove: (productId: string, asUnits: boolean) => void;
  onZoom: (product: Product) => void;
  onToggleOrderAsUnits: (productId: string, asUnits: boolean) => void;
  viewMode: 'compact' | 'full';
  quantityDrafts?: Record<string, string>;
};

export default function OrderRequestItems({ items, products, onQuantityChange, onRemove, onZoom, onToggleOrderAsUnits, viewMode, quantityDrafts = {} }: OrderRequestItemsProps) {
  const containerClass = viewMode === 'compact' ? "h-full pr-4 border rounded-md max-h-[40vh] md:max-h-full overflow-y-auto" : "h-full pr-4";

  return (
    <ScrollArea className={containerClass}>
      <div className="p-1 md:p-4 space-y-2">
      {items.length === 0 ? (
        <p className="text-center text-muted-foreground py-8">Aucun produit ajouté.</p>
      ) : (
        <>
          {items.map(item => {
            const product = products.find(p => p.id === item.productId);
            if (!product) return null;
            const draftKey = `${item.productId}-${item.orderAsUnits}`;
            return (
              <div key={draftKey} className="flex items-center justify-between gap-2 p-2 border rounded-md bg-card">
                <div className="flex items-center gap-2 min-w-0">
                    <div className="relative group cursor-pointer flex-shrink-0" onClick={() => onZoom(product)}>
                        <Image
                            src={product.image}
                            alt={product.name}
                            width={32}
                            height={32}
                            className="rounded-md object-cover aspect-square shrink-0"
                            data-ai-hint="grocery product"
                        />
                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                        <ZoomIn className="h-4 w-4 text-white"/>
                        </div>
                    </div>
                    <div className="flex-1 flex flex-col min-w-0">
                    <span className="font-medium truncate text-xs sm:text-sm">{product.name.toUpperCase()}</span>
                    <div className="flex items-center gap-2">
                        {product.isPack && (
                        <Badge variant="outline">{item.orderAsUnits ? 'Unité' : 'Pack'}</Badge>
                        )}
                        <Badge variant={product.stock > 0 ? "outline" : "destructive"} className="text-[10px]">
                        Stock: {product.stock === 0 ? '0' : product.stock}
                        </Badge>
                    </div>
                    </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                    <Button type="button" variant="outline" size="icon" className="h-8 w-8 shrink-0" onClick={() => onQuantityChange(item.productId, item.originalQuantity - 1, item.orderAsUnits)}>
                        <Minus className="h-4 w-4" />
                    </Button>
                    <Input
                      type="number"
                      value={quantityDrafts[draftKey] ?? (item.originalQuantity === 0 ? '' : item.originalQuantity)}
                      onChange={(e) => onQuantityChange(item.productId, e.target.value, item.orderAsUnits)}
                      className="w-12 text-center h-8 text-sm sm:w-20"
                      placeholder="0"
                    />
                    <Button type="button" variant="outline" size="icon" className="h-8 w-8 shrink-0" onClick={() => onQuantityChange(item.productId, item.originalQuantity + 1, item.orderAsUnits)}>
                        <Plus className="h-4 w-4" />
                    </Button>
                </div>
              </div>
            )
          })}
        </>
      )}
      </div>
    </ScrollArea>
  );
}
