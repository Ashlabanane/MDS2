
"use client";

import { useState, useEffect } from "react";
import type { Product, Supplier, SecondarySupplier } from "@/lib/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Trash2, Star, Plus } from "lucide-react";

type MultiSupplierDialogProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  product: Partial<Product>;
  allSuppliers: Supplier[];
  onSave: (updatedSuppliers: {
    supplierId?: string;
    purchasePrice?: number;
    secondarySuppliers?: SecondarySupplier[];
  }) => void;
};

export default function MultiSupplierDialog({
  isOpen,
  onOpenChange,
  product,
  allSuppliers,
  onSave,
}: MultiSupplierDialogProps) {
  const [primarySupplierId, setPrimarySupplierId] = useState(product.supplierId);
  const [primaryPurchasePrice, setPrimaryPurchasePrice] = useState<number | string | undefined>(product.purchasePrice);
  const [secondarySuppliers, setSecondarySuppliers] = useState<SecondarySupplier[]>(product.secondarySuppliers || []);

  const [newSupplierId, setNewSupplierId] = useState('');
  const [newPurchasePrice, setNewPurchasePrice] = useState<string | number>('');

  // Réinitialise à l'ouverture seulement (l'objet produit est recréé à chaque rendu du parent).
  useEffect(() => {
    if (!isOpen) return;
    setPrimarySupplierId(product.supplierId);
    setPrimaryPurchasePrice(product.purchasePrice);
    setSecondarySuppliers(product.secondarySuppliers || []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleAddSecondary = () => {
    if (newSupplierId && newPurchasePrice) {
      const newSecondary: SecondarySupplier = {
        supplierId: newSupplierId,
        purchasePrice: Number(newPurchasePrice),
      };
      setSecondarySuppliers([...secondarySuppliers, newSecondary]);
      setNewSupplierId('');
      setNewPurchasePrice('');
    }
  };

  const handleRemoveSecondary = (supplierIdToRemove: string) => {
    setSecondarySuppliers(secondarySuppliers.filter(s => s.supplierId !== supplierIdToRemove));
  };
  
  const handlePromoteToPrimary = (supplierToPromote: SecondarySupplier) => {
    if (!primarySupplierId || primaryPurchasePrice === undefined) {
      // If there's no primary, just promote
      setPrimarySupplierId(supplierToPromote.supplierId);
      setPrimaryPurchasePrice(supplierToPromote.purchasePrice);
      setSecondarySuppliers(secondarySuppliers.filter(s => s.supplierId !== supplierToPromote.supplierId));
    } else {
      // Demote current primary to secondary
      const demotedPrimary: SecondarySupplier = {
        supplierId: primarySupplierId,
        purchasePrice: Number(primaryPurchasePrice) || 0,
      };
      
      // Promote the new one
      setPrimarySupplierId(supplierToPromote.supplierId);
      setPrimaryPurchasePrice(supplierToPromote.purchasePrice);

      // Update secondary list
      const newSecondaryList = secondarySuppliers.filter(s => s.supplierId !== supplierToPromote.supplierId);
      newSecondaryList.push(demotedPrimary);
      setSecondarySuppliers(newSecondaryList);
    }
  };

  const handleSaveChanges = () => {
    const priceToSave = primaryPurchasePrice === '' || primaryPurchasePrice == null ? undefined : Number(primaryPurchasePrice);
    onSave({
      supplierId: primarySupplierId,
      purchasePrice: isNaN(priceToSave as number) ? undefined : priceToSave,
      secondarySuppliers: secondarySuppliers,
    });
    onOpenChange(false);
  };
  
  const availableSuppliers = allSuppliers.filter(s => 
    s.id !== primarySupplierId && !secondarySuppliers.some(ss => ss.supplierId === s.id)
  );

  const displayPrimaryPrice =
    primaryPurchasePrice != null && primaryPurchasePrice !== ""
        ? Number(primaryPurchasePrice).toFixed(2)
        : "N/A";

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Gérer les fournisseurs pour "{product.name}"</DialogTitle>
          <DialogDescription>Définissez un fournisseur principal et des fournisseurs alternatifs avec leurs prix d'achat.</DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-6">
            {/* Primary Supplier */}
            <div className="space-y-2">
                <h3 className="font-semibold text-lg flex items-center gap-2"><Star className="h-5 w-5 text-amber-500 fill-amber-400"/> Fournisseur Principal</h3>
                <div className="p-4 border rounded-lg bg-background">
                    <p className="font-medium">{allSuppliers.find(s => s.id === primarySupplierId)?.name || 'Aucun fournisseur principal'}</p>
                    <p className="text-sm text-muted-foreground">Prix d'achat: {displayPrimaryPrice}€</p>
                </div>
            </div>

            {/* Secondary Suppliers */}
            <div className="space-y-2">
                <h3 className="font-semibold text-lg">Fournisseurs Secondaires</h3>
                <div className="space-y-2">
                    {secondarySuppliers.length > 0 ? (
                        secondarySuppliers.map(secSupplier => (
                            <div key={secSupplier.supplierId} className="flex items-center justify-between p-3 border rounded-md">
                                <div>
                                    <p>{allSuppliers.find(s => s.id === secSupplier.supplierId)?.name}</p>
                                    <p className="text-sm text-muted-foreground">Prix d'achat: {secSupplier.purchasePrice.toFixed(2)}€</p>
                                </div>
                                <div className="flex items-center gap-2">
                                     <Button variant="outline" size="sm" onClick={() => handlePromoteToPrimary(secSupplier)}>
                                        <Star className="h-4 w-4 mr-2"/> Principal
                                    </Button>
                                    <Button variant="destructive" size="icon" onClick={() => handleRemoveSecondary(secSupplier.supplierId)}>
                                        <Trash2 className="h-4 w-4"/>
                                    </Button>
                                </div>
                            </div>
                        ))
                    ) : (
                        <p className="text-sm text-muted-foreground text-center py-4">Aucun fournisseur secondaire.</p>
                    )}
                </div>
            </div>
            
             {/* Add Secondary Supplier Form */}
            <div className="space-y-2 pt-4 border-t">
                 <h3 className="font-semibold">Ajouter un fournisseur secondaire</h3>
                 <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                        <Label htmlFor="new-supplier" className="sr-only">Fournisseur</Label>
                        <Select value={newSupplierId} onValueChange={setNewSupplierId}>
                            <SelectTrigger id="new-supplier">
                                <SelectValue placeholder="Choisir un fournisseur"/>
                            </SelectTrigger>
                            <SelectContent>
                                {availableSuppliers.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div>
                         <Label htmlFor="new-price" className="sr-only">Prix d'achat</Label>
                         <Input id="new-price" type="number" placeholder="Prix d'achat HT" value={newPurchasePrice} onChange={e => setNewPurchasePrice(e.target.value)} />
                    </div>
                 </div>
                  <Button onClick={handleAddSecondary} disabled={!newSupplierId || !newPurchasePrice}>
                    <Plus className="mr-2 h-4 w-4"/> Ajouter
                  </Button>
            </div>
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={handleSaveChanges}>Sauvegarder les changements</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
