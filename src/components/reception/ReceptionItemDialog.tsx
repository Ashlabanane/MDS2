
"use client";

import { useState, useEffect } from "react";
import type { Product, ReceptionItem } from "@/lib/types";
import { calculateMargin, getPriceHT } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertCircle, BadgePercent, Minus, Plus } from "lucide-react";


type ReceptionItemDialogProps = {
  product: Product;
  receptionItem?: ReceptionItem;
  onClose: () => void;
  onSave: (item: ReceptionItem, updatedProduct?: Product) => void;
  isDemandMode?: boolean;
};

export default function ReceptionItemDialog({ product, receptionItem, onClose, onSave, isDemandMode = false }: ReceptionItemDialogProps) {
  const [quantity, setQuantity] = useState<number | string>(receptionItem?.quantity || "");
  const [purchasePrice, setPurchasePrice] = useState<number | string>(receptionItem?.purchasePrice ?? (product.purchasePrice || ""));
  const [newSellingPrice, setNewSellingPrice] = useState<number | string>(receptionItem?.sellingPrice ?? "");
  const [newMargin, setNewMargin] = useState<number | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isConfirmCloseOpen, setIsConfirmCloseOpen] = useState(false);
  const [barcode, setBarcode] = useState<string>(product.barcode1 || "");

  const initialPurchasePrice = product.purchasePrice || 0;
  const priceHasChanged = initialPurchasePrice !== Number(purchasePrice);

  useEffect(() => {
    if (priceHasChanged) {
        setNewMargin(null);
    }
  }, [purchasePrice, priceHasChanged]);


  const handleApplyCurrentMargin = () => {
    if (!priceHasChanged || !product.margin) {
        return;
    }
    const newPurchasePriceHT = Number(purchasePrice);
    if (isNaN(newPurchasePriceHT) || newPurchasePriceHT <= 0) {
        return;
    }

    const tvaRate = parseFloat(product.tva || '0');
    const newSellingPriceTTC = newPurchasePriceHT * (1 + tvaRate / 100) / (1 - product.margin / 100);
    
    setNewSellingPrice(newSellingPriceTTC.toFixed(2));
    const calculatedMargin = calculateMargin(newSellingPriceTTC, newPurchasePriceHT, product.tva);
    setNewMargin(calculatedMargin);
  };
  
  const handleSellingPriceChange = (value: string) => {
    setNewSellingPrice(value);
    const sp = parseFloat(value);
    const pp = parseFloat(purchasePrice as string);
    if (!isNaN(sp) && !isNaN(pp) && sp > 0 && pp > 0) {
        const calculatedMargin = calculateMargin(sp, pp, product.tva);
        setNewMargin(calculatedMargin);
    } else {
        setNewMargin(null);
    }
  };

  const handleSave = () => {
    const updatedProductFields: Partial<Product> = {};
    let productNeedsUpdate = false;

    if (!isDemandMode) {
      if (priceHasChanged && newSellingPrice !== "" && !isNaN(Number(newSellingPrice))) {
        updatedProductFields.purchasePrice = Number(purchasePrice);
        updatedProductFields.sellingPrice = Number(newSellingPrice);
        updatedProductFields.margin = newMargin ?? product.margin;
        productNeedsUpdate = true;
      }
    }

    if (barcode !== (product.barcode1 || "")) {
      updatedProductFields.barcode1 = barcode;
      productNeedsUpdate = true;
    }
    
    const finalItem: ReceptionItem = {
        productId: product.id,
        productName: product.name,
        quantity: Number(quantity) || 0,
        purchasePrice: !isDemandMode ? (Number(purchasePrice) || undefined) : undefined,
        sellingPrice: !isDemandMode ? (Number(newSellingPrice) || undefined) : undefined
    };

    const updatedProduct = productNeedsUpdate ? { ...product, ...updatedProductFields } : undefined;

    onSave(finalItem, updatedProduct);
  };
  
  const handleCloseAttempt = () => {
    const hasChanges = (
        quantity !== (receptionItem?.quantity || "") || 
        purchasePrice !== (receptionItem?.purchasePrice ?? (product.purchasePrice || "")) ||
        barcode !== (product.barcode1 || "")
    );
    if (hasChanges && quantity) {
      setIsConfirmCloseOpen(true);
    } else {
      onClose();
    }
  };

  const handleQuantityChange = (value: string) => {
    if (value === "" || parseFloat(value) >= 0) {
        setQuantity(value);
    }
  };


  return (
    <>
      <Dialog open={true} onOpenChange={(open) => !open && handleCloseAttempt()}>
        <DialogContent onPointerDownOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{product.name.toUpperCase()}</DialogTitle>
            <DialogDescription>
              Entrez la quantité reçue et ajustez le prix si nécessaire.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
                <Label htmlFor="quantity">Quantité reçue</Label>
                <div className="flex items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-10 w-10"
                        onClick={() => handleQuantityChange(String(Math.max(0, Number(quantity) - 1)))}
                    >
                        <Minus className="h-4 w-4" />
                    </Button>
                    <Input
                        id="quantity"
                        type="number"
                        min="0"
                        value={quantity}
                        onChange={(e) => handleQuantityChange(e.target.value)}
                        placeholder="Quantité"
                        className="text-center h-10 w-24 text-lg"
                    />
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-10 w-10"
                        onClick={() => handleQuantityChange(String(Number(quantity) + 1))}
                    >
                        <Plus className="h-4 w-4" />
                    </Button>
                </div>
            </div>

            {!isDemandMode && (
                <div className="space-y-4 pt-4 border-t">
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <Label htmlFor="purchasePrice">Prix d'achat HT (€)</Label>
                            <Input
                                id="purchasePrice"
                                type="number"
                                step="any"
                                value={purchasePrice}
                                onChange={(e) => setPurchasePrice(e.target.value)}
                                placeholder="Prix d'achat"
                            />
                        </div>
                        <div>
                            <Label htmlFor="barcode">Code-barres</Label>
                            <Input
                                id="barcode"
                                value={barcode}
                                onChange={(e) => setBarcode(e.target.value)}
                                placeholder="Code-barres produit"
                            />
                        </div>
                    </div>
                    {priceHasChanged && (
                        <div className="space-y-3 p-3 border-l-4 border-red-500 bg-red-50 rounded-r-md">
                            <p className="text-red-600 font-semibold flex items-center gap-2">
                                <AlertCircle className="h-5 w-5"/> Prix d'achat modifié
                            </p>

                            <div className="flex flex-col sm:flex-row gap-2 items-end">
                               <div className="w-full sm:w-auto flex-grow">
                                    <Label htmlFor="newSellingPrice">
                                        Nouveau prix de vente TTC (€)
                                        <span className="text-muted-foreground ml-2">(Actuel: {product.sellingPrice?.toFixed(2) || 'N/A'}€)</span>
                                    </Label>
                                    <Input
                                        id="newSellingPrice"
                                        type="number"
                                        step="any"
                                        value={newSellingPrice}
                                        onChange={(e) => handleSellingPriceChange(e.target.value)}
                                        placeholder="Nouveau prix de vente"
                                    />
                               </div>
                                <Button variant="outline" onClick={handleApplyCurrentMargin} disabled={!product.margin}>
                                    Marge actuelle ({product.margin?.toFixed(2)}%)
                                </Button>
                            </div>
                             {newMargin !== null && (
                                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <BadgePercent className="h-4 w-4"/>
                                    <span>Nouvelle marge:</span>
                                    <span className="font-bold">{newMargin.toFixed(2)}%</span>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={handleCloseAttempt}>Annuler</Button>
            <Button onClick={() => setIsConfirmOpen(true)} disabled={!quantity}>
                Valider
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmer les modifications ?</AlertDialogTitle>
            <AlertDialogDescription>
              {priceHasChanged 
                ? "Le prix d'achat et le prix de vente de ce produit seront mis à jour définitivement."
                : "La quantité pour la réception sera enregistrée."
              }
              <br/> Voulez-vous continuer ?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={handleSave}>Confirmer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={isConfirmCloseOpen} onOpenChange={setIsConfirmCloseOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
            <AlertDialogDescription>
                Vous avez des modifications non sauvegardées qui seront perdues.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Rester</AlertDialogCancel>
            <AlertDialogAction onClick={onClose}>Fermer quand même</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
