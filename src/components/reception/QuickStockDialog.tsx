"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Camera, Loader2, Trash2 } from "lucide-react";
import type { Location, Product } from "@/lib/types";
import { api } from "@/lib/api";
import { runAction } from "@/lib/action";
import { findProductByBarcode } from "@/lib/barcode";
import { scanSignal } from "@/lib/scan";
import { cn } from "@/lib/utils";
import {
  CameraScanDialog,
  PackToggle,
  ProductThumb,
  QtyStepper,
  SearchField,
  StockHint,
  useProductSearch,
  type ScanResult,
} from "@/components/shared/picking";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Line = { product: Product; quantity: number; asUnits: boolean; dlc: string; locationId: string };

const SAME_LOCATION = "__same__";

/** Date « aaaa-mm-jj » du champ → minuit local en ISO, comme le sélecteur de DLC des fiches produit. */
const dlcToIso = (value: string) => {
  const [y, m, d] = value.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d).toISOString() : undefined;
};

/**
 * Entrée de stock rapide (onglet Réception) : quelques produits arrivés hors bon de réception.
 * Une DLC ou un emplacement différent du stock en place crée un lot à part.
 * (La sortie rapide est un dialogue distinct, dans l'onglet Commandes.)
 */
export default function QuickStockInDialog({
  open,
  onOpenChange,
  products,
  locations,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  locations: Location[];
  onDone: () => void;
}) {
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const search = useProductSearch(products, query);
  const shown = useMemo(() => search.results.slice(0, 30), [search.results]);

  const reset = () => {
    setQuery("");
    setLines([]);
    setNote("");
    setMessage(null);
  };

  const add = (product: Product) => {
    setLines((prev) => {
      const index = prev.findIndex((l) => l.product.id === product.id);
      if (index > -1) return prev.map((l, i) => (i === index ? { ...l, quantity: l.quantity + 1 } : l));
      return [...prev, { product, quantity: 1, asUnits: false, dlc: "", locationId: SAME_LOCATION }];
    });
    setQuery("");
    setMessage({ ok: true, text: product.name.toUpperCase() });
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  const addByBarcode = (raw: string): ScanResult => {
    const code = raw.trim();
    const product = findProductByBarcode(products, code);
    if (!product) {
      setMessage({ ok: false, text: `Code inconnu : ${code}` });
      return { ok: false, message: `Code inconnu : ${code}` };
    }
    add(product);
    return { ok: true, message: product.name.toUpperCase() };
  };

  const update = (index: number, patch: Partial<Line>) => setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const remove = (index: number) => setLines((prev) => prev.filter((_, i) => i !== index));
  const packsOf = (line: Line) => (line.product.isPack && line.asUnits ? line.quantity / (line.product.packQuantity || 1) : line.quantity);

  const valid = lines.length > 0 && lines.every((l) => l.quantity > 0);

  const submit = async () => {
    if (!valid) return;
    setSaving(true);
    const ok = await runAction(
      () =>
        api.post("/api/stock/quick", {
          direction: "in",
          note: note.trim() || undefined,
          items: lines.map((l) => ({
            productId: l.product.id,
            quantity: l.quantity,
            asUnits: l.product.isPack ? l.asUnits : undefined,
            ...(l.dlc ? { dlc: dlcToIso(l.dlc) } : {}),
            ...(l.locationId !== SAME_LOCATION ? { locationId: l.locationId } : {}),
          })),
        }),
      { error: "Entrée de stock impossible" },
    );
    setSaving(false);
    if (ok) {
      reset();
      onOpenChange(false);
      onDone();
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) reset();
          onOpenChange(next);
        }}
      >
        <DialogContent className="flex max-h-[100dvh] max-w-2xl flex-col gap-3 border-t-4 border-t-emerald-500">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-700">
              <ArrowDownToLine className="h-5 w-5" />Entrée de stock rapide
            </DialogTitle>
            <DialogDescription>Quelques produits arrivés hors bon de réception. Une DLC ou un emplacement différent crée un lot à part.</DialogDescription>
          </DialogHeader>


          <div className="flex gap-2">
            <SearchField
              value={query}
              onChange={(v) => {
                setQuery(v);
                setMessage(null);
              }}
              onEnter={(value) => {
                if (/^\d{6,14}$/.test(value.trim())) scanSignal(addByBarcode(value).ok);
                else if (shown.length === 1) add(shown[0]);
              }}
              inputRef={searchRef}
              autoFocus
              placeholder="Nom, code-barres ou douchette…"
            />
            <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={() => setCameraOpen(true)} aria-label="Scanner avec la caméra">
              <Camera className="h-5 w-5" />
            </Button>
          </div>
          {message && (
            <p role="status" className={cn("rounded-md px-3 py-1.5 text-sm font-medium", message.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900")}>
              {message.ok ? `Ajouté : ${message.text}` : message.text}
            </p>
          )}

          {search.active && (
            <ScrollArea className="max-h-48 rounded-md border">
              <div className="divide-y">
                {shown.map((p) => (
                  <button key={p.id} type="button" onClick={() => add(p)} className="flex w-full items-center gap-3 p-2 text-left hover:bg-muted">
                    <ProductThumb product={p} size={36} />
                    <span className="min-w-0 flex-1 text-sm font-medium">{p.name.toUpperCase()}</span>
                    <StockHint stock={p.stock} />
                  </button>
                ))}
                {shown.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">Aucun produit trouvé.</p>}
              </div>
            </ScrollArea>
          )}

          <ScrollArea className="min-h-0 flex-1">
            <ul className="space-y-2 pr-2" aria-label="Produits du mouvement">
              {lines.map((line, index) => {
                const { product } = line;
                const after = Math.round((product.stock + packsOf(line)) * 100) / 100;
                return (
                  <li key={product.id} className="space-y-2 rounded-md border p-2">
                    <div className="flex items-center gap-2">
                      <ProductThumb product={product} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-semibold leading-tight">{product.name.toUpperCase()}</p>
                        <p className="text-xs text-muted-foreground">
                          Stock {product.stock} → <span className={cn("font-semibold", after < 0 ? "text-destructive" : "text-foreground")}>{after}</span>
                          {product.isPack && " pack(s)"}
                        </p>
                      </div>
                      <QtyStepper value={line.quantity} onChange={(q) => (q <= 0 ? remove(index) : update(index, { quantity: q }))} label={product.name} />
                      <Button type="button" variant="ghost" size="icon" className="h-10 w-10" onClick={() => remove(index)} aria-label={`Retirer ${product.name}`}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    {(
                      <div className="flex flex-wrap items-end gap-2 sm:pl-12">
                        {product.isPack && <PackToggle product={product} asUnits={line.asUnits} onChange={(asUnits) => update(index, { asUnits })} />}
                        {(
                          <>
                            <div>
                              <Label htmlFor={`dlc-${product.id}`} className="text-xs">DLC (facultatif)</Label>
                              <Input id={`dlc-${product.id}`} type="date" value={line.dlc} onChange={(e) => update(index, { dlc: e.target.value })} className="h-9 w-40" />
                            </div>
                            <div>
                              <Label className="text-xs">Emplacement</Label>
                              <Select value={line.locationId} onValueChange={(locationId) => update(index, { locationId })}>
                                <SelectTrigger className="h-9 w-48" aria-label={`Emplacement de ${product.name}`}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={SAME_LOCATION}>Comme le stock actuel</SelectItem>
                                  {locations.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
              {lines.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">Scannez ou recherchez les produits concernés.</li>}
            </ul>
          </ScrollArea>

          <div>
            <Label htmlFor="quick-note" className="text-xs">Note (facultatif)</Label>
            <Textarea id="quick-note" rows={1} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[2.5rem]" />
          </div>

          <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
            <span className="text-sm text-muted-foreground">{lines.length} produit{lines.length > 1 ? "s" : ""}</span>
            <Button type="button" className="bg-emerald-600 hover:bg-emerald-700" onClick={() => void submit()} disabled={!valid || saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Ajouter au stock
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CameraScanDialog
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        onScan={(code) => {
          const result = addByBarcode(code);
          if (result.ok) setCameraOpen(false);
          return result;
        }}
      />
    </>
  );
}
