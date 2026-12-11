

"use client";

import { lotLabel, lotViews } from "@/lib/lots";
import * as React from "react";
import type { Product, Location, Supplier } from "@/lib/types";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import { Badge } from "@/components/ui/badge";
import { Package, Warehouse, Users, CalendarClock, Pencil, Send } from "lucide-react";
import { format, parseISO } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

type ProductDetailDialogProps = {
  product: Product | null;
  locations: Location[];
  suppliers: Supplier[];
  onOpenChange: (open: boolean) => void;
  onEdit: (product: Product) => void;
  onDemand?: (product: Product, quantity: number) => void;
  demandedQuantity?: number;
};

export default function ProductDetailDialog({
  product,
  locations,
  suppliers,
  onOpenChange,
  onEdit,
  onDemand,
  demandedQuantity = 0,
}: ProductDetailDialogProps) {
  const { userRole } = useAuth();
  const isOpen = !!product;
  const [isDemandDialogOpen, setIsDemandDialogOpen] = React.useState(false);
  const [demandQuantityInput, setDemandQuantityInput] = React.useState<number | string>(1);

  const displayPrice = React.useMemo(() => {
    if (!product) return { main: "N/A", sub: null };

    if (product.isPack && product.packQuantity && product.sellingPrice) {
      const packPrice = product.sellingPrice * product.packQuantity;
      return {
        main: `${packPrice.toFixed(2)}€ (le pack)`,
        sub: `soit ${product.sellingPrice.toFixed(2)}€ / unité`,
      };
    }
    
    return {
      main: `${product.sellingPrice?.toFixed(2) || "N/A"}€`,
      sub: null,
    };
  }, [product]);

  React.useEffect(() => {
    if (product) {
      setDemandQuantityInput(demandedQuantity > 0 ? demandedQuantity : 1);
    }
  }, [product, demandedQuantity]);


  const handleEditClick = () => {
    if (product) {
      onEdit(product);
    }
  };

  const handleDemandClick = () => {
    setIsDemandDialogOpen(true);
  }

  const handleConfirmDemand = () => {
    if (product && onDemand && Number(demandQuantityInput) > 0) {
        onDemand(product, Number(demandQuantityInput));
        setIsDemandDialogOpen(false);
        onOpenChange(false);
    }
  }
  
  React.useEffect(() => {
    if(!isOpen) {
        setIsDemandDialogOpen(false);
        setDemandQuantityInput(1);
    }
  }, [isOpen])

  const displayPurchasePrice = React.useMemo(() => {
    if (!product?.purchasePrice) {
      return "N/A";
    }
    if (userRole === 'Caucri') {
      return (product.purchasePrice * 1.05).toFixed(2) + "€";
    }
    return product.purchasePrice.toFixed(2) + "€";
  }, [product, userRole]);


  const canEdit = userRole === 'Patron' || userRole === 'Magasin';

  return (
    <>
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl w-full md:w-auto max-h-[90vh] flex flex-col">
        {product && (
          <>
            <DialogHeader>
              <DialogTitle>{product.name.toUpperCase()}</DialogTitle>
            </DialogHeader>
            <div className="grid md:grid-cols-2 gap-6 overflow-y-auto pr-4">
              <div className="relative group cursor-pointer w-full">
                <Image
                  src={product.image}
                  alt={product.name}
                  width={500}
                  height={500}
                  className="w-full h-auto max-h-[70vh] rounded-md object-contain"
                />
              </div>
              <div>
                <h3 className="text-lg font-semibold border-b pb-2 mb-4">
                  Détails du produit
                </h3>
                <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Package className="h-4 w-4 text-muted-foreground" />{" "}
                      <strong>Stock:</strong>{" "}
                      <Badge
                        variant={product.stock > 0 ? "secondary" : "destructive"}
                      >
                        {product.stock}
                      </Badge>
                    </div>
                    {product.isPack && product.packQuantity && (
                      <div className="flex items-center gap-2">
                        <Package className="h-4 w-4 text-muted-foreground" />{" "}
                        <strong>Pack:</strong> {product.packQuantity} unités
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <Warehouse className="h-4 w-4 text-muted-foreground" />{" "}
                      <strong>Emplacement:</strong>{" "}
                      {locations.find((l) => l.id === product.locationId)?.name ||
                        "Non défini"}
                    </div>
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-muted-foreground" />{" "}
                      <strong>Fournisseur:</strong>{" "}
                      {suppliers.find((s) => s.id === product.supplierId)?.name ||
                        "Non défini"}
                    </div>
                    <div className="flex items-center gap-2">
                      <CalendarClock className="h-4 w-4 text-muted-foreground" />{" "}
                      <strong>DLC:</strong>{" "}
                      {product.dlc
                        ? format(parseISO(product.dlc), "dd/MM/yyyy")
                        : "Non spécifié"}
                    </div>
                    {!!product.lots?.length && (
                      <div>
                        <strong>Lots :</strong>
                        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                          {lotViews(product)
                            .filter((lot) => lot.quantity > 0)
                            .map((lot) => (
                              <li key={lot.key}>
                                {lot.quantity} · {lotLabel(lot, locations)}
                                {lot.main ? " (principal)" : ""}
                              </li>
                            ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <p>
                      <strong>Prix d'achat:</strong>{" "}
                      {displayPurchasePrice}
                    </p>
                    <div>
                      <p>
                        <strong>Prix de vente:</strong>{" "}
                        {displayPrice.main}
                      </p>
                      {displayPrice.sub && (
                        <p className="text-xs text-muted-foreground pl-1">
                          {displayPrice.sub}
                        </p>
                      )}
                    </div>
                    <p>
                      <strong>TVA:</strong> {product.tva || "N/A"}%
                    </p>
                    <p>
                      <strong>Poids:</strong>{" "}
                      {product.weight ? `${product.weight}g` : "N/A"}
                    </p>
                  </div>
                   {product.secondarySuppliers && product.secondarySuppliers.length > 0 && (
                    <div className="col-span-2 mt-2">
                      <p className="text-sm font-medium">Autres fournisseurs:</p>
                      <ul className="list-disc pl-5 text-sm text-muted-foreground">
                        {product.secondarySuppliers.map(ss => {
                          const supplier = suppliers.find(s => s.id === ss.supplierId);
                          return (
                            <li key={ss.supplierId}>
                              {supplier?.name}: {ss.purchasePrice.toFixed(2)}€
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )}
                </div>
                {product.fragile && (
                  <p className="text-sm text-red-500 mt-4">
                    <strong>Produit fragile</strong>
                  </p>
                )}
                <p className="text-sm text-muted-foreground pt-4 mt-4 border-t">
                  {product.category}{" "}
                  {product.subCategory && `> ${product.subCategory}`}
                </p>
              </div>
            </div>
            <DialogFooter className="justify-between pt-4 border-t">
                <div>
                {userRole === 'Patron' && onDemand && (
                    <Button variant="outline" size="icon" onClick={handleDemandClick}>
                        <Send />
                    </Button>
                )}
                </div>
                {canEdit && (
                    <Button variant="outline" size="icon" onClick={handleEditClick}>
                        <Pencil />
                    </Button>
                )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>

    <Dialog open={isDemandDialogOpen} onOpenChange={setIsDemandDialogOpen}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Demander le produit</DialogTitle>
                <DialogDescription>
                    Quelle quantité de "{product?.name.toUpperCase()}" souhaitez-vous demander ?
                </DialogDescription>
            </DialogHeader>
            <div className="py-4">
                <Label htmlFor="demand-quantity">Quantité</Label>
                <Input 
                    id="demand-quantity"
                    type="number"
                    value={demandQuantityInput}
                    onChange={(e) => setDemandQuantityInput(e.target.value)}
                    min="1"
                />
            </div>
            <DialogFooter>
                <Button variant="secondary" onClick={() => setIsDemandDialogOpen(false)}>Annuler</Button>
                <Button onClick={handleConfirmDemand}>Confirmer la demande</Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
    </>
  );
}
