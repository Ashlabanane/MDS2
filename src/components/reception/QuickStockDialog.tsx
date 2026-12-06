"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Camera, Loader2, Trash2 } from "lucide-react";
import type { Location, Product, QuickOutReason } from "@/lib/types";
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

export type QuickDirection = "in" | "out";

type Line = { product: Product; quantity: number; asUnits: boolean; dlc: string; locationId: string };

const REASONS: { value: QuickOutReason; hint: string }[] = [
  { value: "Magasin", hint: "Pris pour la boutique" },
  { value: "Client particulier", hint: "Vente directe à un particulier" },
];
const SAME_LOCATION = "__same__";

/** Date « aaaa-mm-jj » du champ → minuit local en ISO, comme le sélecteur de DLC des fiches produit. */
const dlcToIso = (value: string) => {
  const [y, m, d] = value.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d).toISOString() : undefined;
};

/**
 * Mouvement de stock hors bon de réception :
 * - entrée rapide de quelques produits (avec DLC / emplacement : un lot à part si différents du stock en place) ;
 * - sortie rapide, avec la raison (magasin ou client particulier).
 */
export default function QuickStockDialog({
  open,
  onOpenChange,
  direction,
  onDirectionChange,
  products,
  locations,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  direction: QuickDirection;
  onDirectionChange: (direction: QuickDirection) => void;
  products: Product[];
  locations: Location[];
  onDone: () => void;
}) {
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [reason, setReason] = useState<QuickOutReason | null>(null);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const search = useProductSearch(products, query);
  const shown = useMemo(() => search.results.slice(0, 30), [search.results]);
  const isIn = direction === "in";

  const reset = () => {
    setQuery("");
    setLines([]);
    setReason(null);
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

  const valid = lines.length > 0 && lines.every((l) => l.quantity > 0) && (isIn || !!reason);

  const submit = async () => {
    if (!valid) return;
    setSaving(true);
    const ok = await runAction(
      () =>
        api.post("/api/stock/quick", {
          direction,
          reason: isIn ? undefined : reason,
          note: note.trim() || undefined,
          items: lines.map((l) => ({
            productId: l.product.id,
            quantity: l.quantity,
            asUnits: l.product.isPack ? l.asUnits : undefined,
            ...(isIn && l.dlc ? { dlc: dlcToIso(l.dlc) } : {}),
            ...(isIn && l.locationId !== SAME_LOCATION ? { locationId: l.locationId } : {}),
          })),
        }),
      { error: isIn ? "Entrée de stock impossible" : "Sortie de stock impossible" },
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
        <DialogContent className="flex max-h-[100dvh] max-w-2xl flex-col gap-3">
          <DialogHeader>
            <DialogTitle>{isIn ? "Entrée de stock rapide" : "Sortie de stock rapide"}</DialogTitle>
            <DialogDescription>
              {isIn
                ? "Quelques produits arrivés hors bon de réception. Une DLC ou un emplacement différent crée un lot à part."
                : "Produits pris dans le stock. Les DLC les plus proches sortent en premier."}
            </DialogDescription>
          </DialogHeader>

          <div className="inline-flex self-start rounded-md border p-0.5" role="group" aria-label="Sens du mouvement">
            <Button type="button" size="sm" variant={isIn ? "default" : "ghost"} className="h-9" onClick={() => onDirectionChange("in")} aria-pressed={isIn}>
              <ArrowDownToLine className="mr-1.5 h-4 w-4" />Entrée
            </Button>
            <Button type="button" size="sm" variant={!isIn ? "default" : "ghost"} className="h-9" onClick={() => onDirectionChange("out")} aria-pressed={!isIn}>
              <ArrowUpFromLine className="mr-1.5 h-4 w-4" />Sortie
            </Button>
          </div>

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
                const after = Math.round((product.stock + (isIn ? 1 : -1) * packsOf(line)) * 100) / 100;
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
                    {(product.isPack || isIn) && (
                      <div className="flex flex-wrap items-end gap-2 sm:pl-12">
                        {product.isPack && <PackToggle product={product} asUnits={line.asUnits} onChange={(asUnits) => update(index, { asUnits })} />}
                        {isIn && (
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

          {!isIn && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Pris pour</legend>
              <div className="grid grid-cols-2 gap-2">
                {REASONS.map((r) => (
                  <Button
                    key={r.value}
                    type="button"
                    variant={reason === r.value ? "default" : "outline"}
                    className="h-auto flex-col items-start py-2 text-left"
                    onClick={() => setReason(r.value)}
                    aria-pressed={reason === r.value}
                  >
                    <span className="font-semibold">{r.value}</span>
                    <span className="text-xs font-normal opacity-80">{r.hint}</span>
                  </Button>
                ))}
              </div>
            </fieldset>
          )}
          <div>
            <Label htmlFor="quick-note" className="text-xs">{isIn ? "Note (facultatif)" : "Précision : nom du client, motif… (facultatif)"}</Label>
            <Textarea id="quick-note" rows={1} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[2.5rem]" />
          </div>

          <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
            <span className="text-sm text-muted-foreground">{lines.length} produit{lines.length > 1 ? "s" : ""}</span>
            <Button type="button" onClick={() => void submit()} disabled={!valid || saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isIn ? "Ajouter au stock" : !reason && lines.length ? "Choisissez pour qui" : "Sortir du stock"}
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
