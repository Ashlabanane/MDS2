"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Image from "next/image";
import { Search } from "lucide-react";
import type { BillingDocument, DocumentType, Order, Product } from "@/lib/types";
import { normalizeString, cn } from "@/lib/utils";
import { runAction } from "@/lib/action";
import { findProductByBarcode } from "@/lib/barcode";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import type { AppSettings } from "@/lib/types";

export const DOC_TYPES: DocumentType[] = ["Devis", "Facture", "Bon de livraison", "Avoir"];
export const DOC_LABELS: Record<DocumentType, { singular: string; plural: string }> = {
  Devis: { singular: "devis", plural: "Devis" },
  Facture: { singular: "facture", plural: "Factures" },
  "Bon de livraison": { singular: "bon de livraison", plural: "Bons de livraison" },
  Avoir: { singular: "avoir", plural: "Avoirs" },
};

export function StatusBadge({ doc }: { doc: Pick<BillingDocument, "status"> }) {
  return doc.status === "Finalisé" ? (
    <Badge className="bg-emerald-600 hover:bg-emerald-600">Finalisé</Badge>
  ) : (
    <Badge variant="secondary">Brouillon</Badge>
  );
}

export function downloadDocument(doc: BillingDocument, settings: AppSettings) {
  return runAction(async () => {
    const { downloadDocumentPdf } = await import("@/lib/pdf/documents");
    await downloadDocumentPdf(doc, settings);
    return true;
  }, { error: "Génération du PDF impossible" });
}

export function ProductPicker({
  products,
  onSelect,
  quantities,
}: {
  products: Product[];
  onSelect: (product: Product) => void;
  /** Quantités déjà présentes dans le document, affichées sur chaque résultat. */
  quantities?: Map<string, number>;
}) {
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search);
  // Noms normalisés une seule fois (≈ 2 000 produits) : la frappe reste fluide.
  const index = useMemo(() => products.map((p) => ({ p, text: normalizeString(`${p.name} ${p.invoiceName ?? ""}`) })), [products]);
  const results = useMemo(() => {
    const term = normalizeString(deferred.trim());
    if (term.length < 2) return [];
    const byCode = findProductByBarcode(products, deferred);
    if (byCode) return [byCode];
    const tokens = term.split(/\s+/);
    return index.filter((e) => tokens.every((t) => e.text.includes(t))).slice(0, 60).map((e) => e.p);
  }, [products, index, deferred]);
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Nom ou code-barres…" className="pl-10" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
      </div>
      <ScrollArea className="h-80 max-h-[55dvh]">
        <div className="space-y-1">
          {search.trim().length < 2 && <p className="pt-10 text-center text-muted-foreground">Tapez au moins 2 caractères.</p>}
          {results.map((p) => (
            <button key={p.id} type="button" onClick={() => onSelect(p)} className="flex w-full items-center gap-3 rounded-md border p-2 text-left hover:bg-muted">
              <Image src={p.image} alt="" width={36} height={36} className="rounded" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{p.name.toUpperCase()}</span>
                {p.isStandby && <span className="text-xs font-semibold text-amber-700">Stand-by</span>}
              </span>
              <span className="text-sm tabular-nums text-muted-foreground">{p.sellingPrice?.toFixed(2) ?? "—"} €</span>
              {!!quantities?.get(p.id) && <Badge className="tabular-nums">× {quantities.get(p.id)}</Badge>}
            </button>
          ))}
          {search.trim().length >= 2 && results.length === 0 && <p className="pt-10 text-center text-muted-foreground">Aucun produit trouvé.</p>}
        </div>
      </ScrollArea>
    </div>
  );
}

export function OrderPicker({ orders, onConfirm }: { orders: Order[]; onConfirm: (ids: string[]) => void }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const list = useMemo(() => {
    const term = normalizeString(search.trim());
    return orders
      .filter((o) => o.status === "Livré" || o.status === "Validé")
      .filter((o) => !term || normalizeString(`${o.name ?? ""} ${o.number ?? ""} ${o.requester}`).includes(term))
      .slice(0, 200);
  }, [orders, search]);
  const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  return (
    <div className="space-y-3">
      <Input placeholder="Rechercher une commande (nom, numéro, demandeur)…" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
      <ScrollArea className="h-80 rounded-md border">
        <div className="space-y-1 p-2">
          {list.map((o) => (
            <label key={o.id} className={cn("flex cursor-pointer items-center gap-3 rounded-md border p-2", selected.includes(o.id) && "border-primary bg-primary/5")}>
              <Checkbox checked={selected.includes(o.id)} onCheckedChange={() => toggle(o.id)} />
              <span className="flex-1">
                <span className="font-medium">{o.name?.toUpperCase() || `Commande n°${o.number}`}</span>
                <span className="block text-xs text-muted-foreground">
                  {o.requester} – {new Date(o.deliveredAt ?? o.date).toLocaleDateString("fr-FR")} – {o.items.length} article(s)
                </span>
              </span>
              <Badge variant="outline">{o.status}</Badge>
            </label>
          ))}
          {list.length === 0 && <p className="py-10 text-center text-muted-foreground">Aucune commande validée ou livrée.</p>}
        </div>
      </ScrollArea>
      <div className="flex justify-end">
        <Button onClick={() => onConfirm(selected)} disabled={!selected.length}>Créer à partir de {selected.length || ""} commande(s)</Button>
      </div>
    </div>
  );
}

