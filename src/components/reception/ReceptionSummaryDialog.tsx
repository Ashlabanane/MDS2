"use client";

import type { Product, Reception } from "@/lib/types";
import { formatEuro } from "@/lib/pricing";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Détail d'un arrivage, ouvert depuis une notification (nouvel arrivage, changement de prix) :
 * produits reçus, quantités, DLC et prix (ancien → nouveau quand il a changé).
 */
export default function ReceptionSummaryDialog({
  reception,
  products,
  onClose,
}: {
  reception: Reception | null;
  products: Product[];
  onClose: () => void;
}) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const title = reception?.name?.toUpperCase() || (reception ? `Réception n°${reception.number ?? reception.id.slice(0, 5)}` : "");
  return (
    <Dialog open={!!reception} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[100dvh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {title}
            {reception && <Badge variant="outline">{reception.status}</Badge>}
          </DialogTitle>
          <DialogDescription>
            {reception &&
              `Par ${reception.creator}, ${new Date(reception.validatedAt ?? reception.date).toLocaleDateString("fr-FR")} · ${reception.items.length} produit${reception.items.length > 1 ? "s" : ""}`}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-2">Produit</th>
                <th className="p-2 text-right">Qté</th>
                <th className="p-2 text-right">Prix d&apos;achat</th>
                <th className="p-2 text-right">Prix de vente</th>
              </tr>
            </thead>
            <tbody>
              {reception?.items.map((item) => {
                const product = byId.get(item.productId);
                const received = item.receivedQuantity ?? item.quantity;
                // Après validation, la fiche porte déjà le nouveau prix : on montre le prix saisi à la réception.
                const priceCell = (value?: number, current?: number) =>
                  value === undefined ? (current !== undefined ? formatEuro(current) : "—") : formatEuro(value);
                return (
                  <tr key={item.productId} className="border-t">
                    <td className="p-2">
                      <p className="font-medium">{(product?.name ?? item.productName).toUpperCase()}</p>
                      {item.dlc && <p className="text-xs text-muted-foreground">DLC {new Date(item.dlc).toLocaleDateString("fr-FR")}</p>}
                    </td>
                    <td className="p-2 text-right tabular-nums">
                      {received}
                      {received !== item.quantity && <span className="block text-xs text-orange-600">attendu {item.quantity}</span>}
                    </td>
                    <td className="p-2 text-right tabular-nums">{priceCell(item.purchasePrice, product?.purchasePrice)}</td>
                    <td className="p-2 text-right tabular-nums">{priceCell(item.sellingPrice, product?.sellingPrice)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
