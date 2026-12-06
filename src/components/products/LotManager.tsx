"use client";

import { useState } from "react";
import { GitMerge, Layers, Loader2, PackageMinus, Pencil, Plus } from "lucide-react";
import type { Location, Product } from "@/lib/types";
import { api } from "@/lib/api";
import { runAction } from "@/lib/action";
import { lotViews, placeCode, type LotView } from "@/lib/lots";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const NONE = "__none__";

type Draft = { quantity: string; dlc: string; locationId: string; aisle: string; rack: string; height: string };

/** ISO → « aaaa-mm-jj » local pour un champ date. */
const toDateInput = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** « aaaa-mm-jj » → minuit local en ISO (même convention que le sélecteur de DLC). */
const fromDateInput = (value: string) => {
  const [y, m, d] = value.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d).toISOString() : null;
};

const draftOf = (lot?: LotView): Draft => ({
  quantity: lot ? String(lot.quantity) : "",
  dlc: toDateInput(lot?.dlc),
  locationId: lot?.locationId ?? NONE,
  aisle: lot?.aisle ?? "",
  rack: lot?.rack ? String(lot.rack) : "",
  height: lot?.height ? String(lot.height) : "",
});

function PlaceFields({ draft, onChange, locations }: { draft: Draft; onChange: (draft: Draft) => void; locations: Location[] }) {
  const location = locations.find((l) => l.id === draft.locationId);
  const range = (n?: number) => Array.from({ length: n ?? 0 }, (_, i) => i + 1);
  return (
    <>
      <div>
        <Label className="text-xs">Emplacement</Label>
        <Select value={draft.locationId} onValueChange={(locationId) => onChange({ ...draft, locationId, aisle: "", rack: "", height: "" })}>
          <SelectTrigger className="h-9" aria-label="Emplacement du lot"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Non précisé</SelectItem>
            {locations.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {location && (location.aisleCount || location.rackCount || location.heightCount) ? (
        <div className="grid grid-cols-3 gap-2">
          <Select value={draft.aisle || NONE} onValueChange={(v) => onChange({ ...draft, aisle: v === NONE ? "" : v })}>
            <SelectTrigger className="h-9" aria-label="Allée"><SelectValue placeholder="Allée" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Allée –</SelectItem>
              {range(location.aisleCount).map((n) => { const a = String.fromCharCode(64 + n); return <SelectItem key={a} value={a}>{a}</SelectItem>; })}
            </SelectContent>
          </Select>
          <Select value={draft.rack || NONE} onValueChange={(v) => onChange({ ...draft, rack: v === NONE ? "" : v })}>
            <SelectTrigger className="h-9" aria-label="Rack"><SelectValue placeholder="Rack" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Rack –</SelectItem>
              {range(location.rackCount).map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={draft.height || NONE} onValueChange={(v) => onChange({ ...draft, height: v === NONE ? "" : v })}>
            <SelectTrigger className="h-9" aria-label="Hauteur"><SelectValue placeholder="Hauteur" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Haut. –</SelectItem>
              {range(location.heightCount).map((n) => <SelectItem key={n} value={String(n)}>{String(n).padStart(2, "0")}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      ) : null}
    </>
  );
}

/**
 * Lots d'un produit : le stock peut être réparti entre plusieurs DLC et plusieurs emplacements.
 * Le lot principal correspond à la DLC / l'emplacement de la fiche ; les sorties prennent la DLC la plus proche.
 */
export default function LotManager({ product, locations, onChanged }: { product: Product; locations: Location[]; onChanged: (product: Product) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(draftOf());
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<{ lot: LotView; mode: "merge" | "remove" } | null>(null);
  const lots = lotViews(product);
  const unit = product.isPack ? "pack(s)" : "unité(s)";
  const locationName = (id?: string) => locations.find((l) => l.id === id)?.name;

  const placeBody = (d: Draft) => ({
    dlc: d.dlc ? fromDateInput(d.dlc) : null,
    locationId: d.locationId === NONE ? null : d.locationId,
    aisle: d.aisle || null,
    rack: d.rack ? Number(d.rack) : null,
    height: d.height ? Number(d.height) : null,
  });

  const call = async (request: () => Promise<Product>) => {
    setBusy(true);
    const updated = await runAction(request, { error: "Modification du lot impossible" });
    setBusy(false);
    if (updated) {
      setEditing(null);
      onChanged(updated);
    }
  };

  const save = (lot: LotView | null) => {
    const quantity = Number(draft.quantity);
    if (!(quantity >= 0) || (!lot && !(quantity > 0))) return;
    if (!lot) return call(() => api.post<Product>(`/api/products/${product.id}/lots`, { quantity, ...placeBody(draft) }));
    if (lot.main) return call(() => api.patch<Product>(`/api/products/${product.id}/lots`, { quantity }));
    return call(() => api.patch<Product>(`/api/products/${product.id}/lots/${lot.lotId}`, { quantity, ...placeBody(draft) }));
  };

  const startEdit = (key: string, lot?: LotView) => {
    setEditing(key);
    setDraft(draftOf(lot));
  };

  const form = (lot: LotView | null) => (
    <form
      className="space-y-2 rounded-md border bg-muted/30 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save(lot);
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="lot-qty" className="text-xs">Quantité ({unit})</Label>
          <Input id="lot-qty" type="number" min={0} step="any" inputMode="decimal" value={draft.quantity} onChange={(e) => setDraft({ ...draft, quantity: e.target.value })} className="h-9" autoFocus />
        </div>
        {!lot?.main && (
          <div>
            <Label htmlFor="lot-dlc" className="text-xs">DLC</Label>
            <Input id="lot-dlc" type="date" value={draft.dlc} onChange={(e) => setDraft({ ...draft, dlc: e.target.value })} className="h-9" />
          </div>
        )}
      </div>
      {!lot?.main && <PlaceFields draft={draft} onChange={setDraft} locations={locations} />}
      {lot?.main && <p className="text-xs text-muted-foreground">La DLC et l&apos;emplacement du lot principal se modifient dans les champs au-dessus.</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(null)}>Annuler</Button>
        <Button type="submit" size="sm" disabled={busy || draft.quantity === "" || (!lot && !(Number(draft.quantity) > 0))}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {lot ? "Enregistrer" : "Ajouter le lot"}
        </Button>
      </div>
    </form>
  );

  return (
    <section className="space-y-2" aria-label="Lots">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Layers className="h-4 w-4" />Lots (DLC et emplacements)</h3>
        {editing !== "new" && (
          <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => startEdit("new")}>
            <Plus className="mr-1 h-4 w-4" />Ajouter un lot
          </Button>
        )}
      </div>
      {lots.length === 1 && editing !== "new" && (
        <p className="text-xs text-muted-foreground">
          Un seul lot. Ajoutez-en un pour du stock avec une autre DLC ou rangé ailleurs : les sorties prendront d&apos;abord la DLC la plus proche.
        </p>
      )}
      {editing === "new" && form(null)}
      {lots.length > 1 && (
        <ul className="space-y-1.5">
          {lots.map((lot, index) => (
            <li key={lot.key} className="space-y-1.5">
              <div className="flex items-center gap-2 rounded-md border p-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium tabular-nums">
                    {lot.quantity} {unit}
                    {lot.main && <Badge variant="secondary" className="ml-2">Principal</Badge>}
                    {index === 0 && <Badge variant="outline" className="ml-1">Sort en premier</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {lot.dlc ? `DLC ${new Date(lot.dlc).toLocaleDateString("fr-FR")}` : "Sans DLC"}
                    {" · "}
                    {[locationName(lot.locationId), placeCode(lot)].filter(Boolean).join(" ") || "Emplacement non précisé"}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9" onClick={() => startEdit(lot.key, lot)} aria-label="Modifier le lot">
                  <Pencil className="h-4 w-4" />
                </Button>
                {!lot.main && (
                  <>
                    <Button type="button" variant="ghost" size="icon" className="h-9 w-9" onClick={() => setToDelete({ lot, mode: "merge" })} aria-label="Fusionner avec le lot principal" title="Fusionner avec le lot principal">
                      <GitMerge className="h-4 w-4" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-destructive" onClick={() => setToDelete({ lot, mode: "remove" })} aria-label="Sortir le lot du stock" title="Sortir le lot du stock">
                      <PackageMinus className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </div>
              {editing === lot.key && form(lot)}
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{toDelete?.mode === "merge" ? "Fusionner ce lot ?" : "Sortir ce lot du stock ?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete?.mode === "merge"
                ? `Les ${toDelete.lot.quantity} ${unit} rejoignent le lot principal (sa DLC et son emplacement). Le stock total ne change pas.`
                : `Le stock baisse de ${toDelete?.lot.quantity} ${unit} (produits périmés, cassés…). Le mouvement est enregistré dans l'historique.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = toDelete;
                setToDelete(null);
                if (target) void call(() => api.del<Product>(`/api/products/${product.id}/lots/${target.lot.lotId}?mode=${target.mode}`));
              }}
            >
              {toDelete?.mode === "merge" ? "Fusionner" : "Sortir du stock"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
