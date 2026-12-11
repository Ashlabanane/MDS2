"use client";

import { useState } from "react";
import { BadgePercent } from "lucide-react";
import type { Product, ReceptionItem } from "@/lib/types";
import { calculateMargin, formatEuro } from "@/lib/pricing";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type ReceptionItemDialogProps = {
  product: Product;
  item: ReceptionItem;
  onClose: () => void;
  /** `barcode` est renseigné seulement s'il a changé : il est enregistré tout de suite sur le produit. */
  onSave: (item: ReceptionItem, barcode?: string) => void;
};

const toNumber = (value: string) => (value.trim() === "" ? NaN : Number(value.replace(",", ".")));

/**
 * Prix et code-barres d'une ligne de réception. Les nouveaux prix sont
 * appliqués au produit lors de la validation de la réception, pas avant.
 */
export default function ReceptionItemDialog({ product, item, onClose, onSave }: ReceptionItemDialogProps) {
  const [purchase, setPurchase] = useState(String(item.purchasePrice ?? product.purchasePrice ?? ""));
  const [selling, setSelling] = useState(item.sellingPrice !== undefined ? String(item.sellingPrice) : "");
  const [barcode, setBarcode] = useState(product.barcode1 ?? "");

  const purchaseValue = toNumber(purchase);
  const sellingValue = toNumber(selling);
  const purchaseChanged = !isNaN(purchaseValue) && purchaseValue !== product.purchasePrice;
  const effectiveSelling = !isNaN(sellingValue) ? sellingValue : product.sellingPrice ?? 0;
  const margin = !isNaN(purchaseValue) && purchaseValue > 0 && effectiveSelling > 0 ? calculateMargin(effectiveSelling, purchaseValue, product.tva) : NaN;

  const applyCurrentMargin = () => {
    if (!product.margin || isNaN(purchaseValue) || purchaseValue <= 0) return;
    const tva = parseFloat(product.tva || "0");
    setSelling(((purchaseValue * (1 + tva / 100)) / (1 - product.margin / 100)).toFixed(2));
  };

  const save = () => {
    onSave(
      {
        ...item,
        purchasePrice: purchaseChanged ? purchaseValue : undefined,
        sellingPrice: !isNaN(sellingValue) && sellingValue !== product.sellingPrice ? sellingValue : undefined,
      },
      barcode.trim() !== (product.barcode1 ?? "") ? barcode.trim() : undefined,
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[100dvh] overflow-y-auto">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="leading-tight">{product.name.toUpperCase()}</DialogTitle>
          <DialogDescription>
            Actuellement : achat {formatEuro(product.purchasePrice ?? 0)} HT – vente {formatEuro(product.sellingPrice ?? 0)} TTC
            {product.margin ? ` – marge ${product.margin.toFixed(1)} %` : ""}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="ri-purchase">Prix d&apos;achat HT (€)</Label>
              <Input id="ri-purchase" inputMode="decimal" value={purchase} onChange={(e) => setPurchase(e.target.value)} className="h-11 text-base" autoFocus />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ri-selling">Prix de vente TTC (€)</Label>
              <Input id="ri-selling" inputMode="decimal" value={selling} onChange={(e) => setSelling(e.target.value)} placeholder={product.sellingPrice ? product.sellingPrice.toFixed(2) : ""} className="h-11 text-base" />
            </div>
          </div>
          {purchaseChanged && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border-l-4 border-amber-500 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <span className="font-medium">Prix d&apos;achat modifié.</span>
              {product.margin ? (
                <Button type="button" size="sm" variant="outline" onClick={applyCurrentMargin}>
                  Garder la marge de {product.margin.toFixed(1)} %
                </Button>
              ) : null}
            </div>
          )}
          {!isNaN(margin) && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <BadgePercent className="h-4 w-4" />
              Marge obtenue : <span className="font-semibold text-foreground">{margin.toFixed(1)} %</span>
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor="ri-barcode">Code-barres</Label>
            <Input id="ri-barcode" inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value)} className="h-11 font-mono" />
          </div>
          <DialogFooter className="flex-row gap-2">
            <Button type="button" variant="outline" className="h-11 flex-1 sm:flex-none" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" className="h-11 flex-1 sm:flex-none">
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
