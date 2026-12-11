"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Camera, Loader2, MapPin, RotateCcw } from "lucide-react";
import type { Location, Product } from "@/lib/types";
import { api } from "@/lib/api";
import { runAction } from "@/lib/action";
import { findProductByBarcode } from "@/lib/barcode";
import { parseLocationBarcode, placeLabel, type Place } from "@/lib/location-code";
import { scanSignal } from "@/lib/scan";
import { cn } from "@/lib/utils";
import { CameraScanDialog, ProductThumb, SearchField, StockHint, useProductSearch, type ScanResult } from "@/components/shared/picking";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const NONE = "__none__";
const range = (n?: number) => Array.from({ length: n ?? 0 }, (_, i) => i + 1);

/**
 * Déplacement d'un produit : on bipe le produit, puis l'étiquette de l'emplacement (allée / rack),
 * on vérifie « de → vers » et on confirme. Tout peut aussi se choisir à la main.
 * Les déplacements s'enchaînent : après confirmation, on repart sur le produit suivant.
 */
export default function MoveProductDialog({
  open,
  onOpenChange,
  products,
  locations,
  onMoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  locations: Location[];
  onMoved: () => void;
}) {
  const [query, setQuery] = useState("");
  const [product, setProduct] = useState<Product | null>(null);
  const [target, setTarget] = useState<Place | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const search = useProductSearch(products, product ? "" : query);
  const shown = useMemo(() => search.results.slice(0, 20), [search.results]);
  const location = locations.find((l) => l.id === target?.locationId);
  const current = product ? { locationId: product.locationId, aisle: product.aisle, rack: product.rack, height: product.height } : null;

  useEffect(() => {
    if (open) requestAnimationFrame(() => scanRef.current?.focus());
  }, [open, product, target]);

  const restart = () => {
    setProduct(null);
    setTarget(null);
    setQuery("");
  };

  const pick = (found: Product) => {
    setProduct(found);
    setTarget(null);
    setQuery("");
    setMessage({ ok: true, text: `${found.name.toUpperCase()} – bipez maintenant l'emplacement.` });
  };

  /** Un même champ reçoit les deux bips : étiquette d'emplacement ou code produit. */
  const handleCode = (raw: string): ScanResult => {
    const code = raw.trim();
    setQuery("");
    const place = parseLocationBarcode(code, locations);
    if (place) {
      if (!product) {
        setMessage({ ok: false, text: "Bipez d'abord le produit à déplacer." });
        return { ok: false, message: "Bipez d'abord le produit" };
      }
      setTarget(place);
      setMessage({ ok: true, text: `Nouvel emplacement : ${placeLabel(place, locations)}` });
      return { ok: true, message: placeLabel(place, locations) };
    }
    const found = findProductByBarcode(products, code);
    if (!found) {
      setMessage({ ok: false, text: `Code inconnu : ${code}` });
      return { ok: false, message: `Code inconnu : ${code}` };
    }
    pick(found);
    return { ok: true, message: found.name.toUpperCase() };
  };

  const setManual = (patch: Partial<Place>) => setTarget((prev) => (prev ? { ...prev, ...patch } : prev));

  const confirm = async () => {
    if (!product || !target?.locationId) return;
    setSaving(true);
    const moved = await runAction(
      () =>
        api.patch(`/api/products/${product.id}`, {
          locationId: target.locationId,
          aisle: target.aisle ?? null,
          rack: target.rack ?? null,
          height: target.height ?? null,
        }),
      { error: "Déplacement impossible" },
    );
    setSaving(false);
    if (!moved) return;
    setMessage({ ok: true, text: `${product.name.toUpperCase()} déplacé vers ${placeLabel(target, locations)}.` });
    restart();
    onMoved();
  };

  const unchanged =
    !!product &&
    !!target &&
    target.locationId === (product.locationId ?? "") &&
    (target.aisle ?? "") === (product.aisle ?? "") &&
    (target.rack ?? 0) === (product.rack ?? 0) &&
    (target.height ?? 0) === (product.height ?? 0);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            restart();
            setMessage(null);
          }
          onOpenChange(next);
        }}
      >
        <DialogContent className="flex max-h-[100dvh] max-w-xl flex-col gap-3">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><MapPin className="h-5 w-5" />Déplacer un produit</DialogTitle>
            <DialogDescription>1. Bipez le produit · 2. Bipez l&apos;étiquette de l&apos;emplacement (ou choisissez-le) · 3. Confirmez.</DialogDescription>
          </DialogHeader>

          <div className="flex gap-2">
            <SearchField
              value={query}
              onChange={setQuery}
              onEnter={(value) => {
                if (!value.trim()) return;
                if (parseLocationBarcode(value, locations) || /^\d{6,14}$/.test(value.trim())) scanSignal(handleCode(value).ok);
                else if (!product && shown.length === 1) pick(shown[0]);
              }}
              inputRef={scanRef}
              placeholder={product ? "Bipez l'étiquette de l'emplacement…" : "Bipez ou cherchez le produit…"}
            />
            <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={() => setCameraOpen(true)} aria-label="Scanner avec la caméra">
              <Camera className="h-5 w-5" />
            </Button>
          </div>
          {message && (
            <p role="status" className={cn("rounded-md px-3 py-1.5 text-sm font-medium", message.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900")}>
              {message.text}
            </p>
          )}

          {!product && search.active && (
            <div className="max-h-56 overflow-y-auto rounded-md border">
              {shown.map((p) => (
                <button key={p.id} type="button" className="flex w-full items-center gap-3 border-b p-2 text-left last:border-b-0 hover:bg-muted" onClick={() => pick(p)}>
                  <ProductThumb product={p} size={36} />
                  <span className="min-w-0 flex-1 text-sm font-medium">{p.name.toUpperCase()}</span>
                  <StockHint stock={p.stock} />
                </button>
              ))}
              {shown.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">Aucun produit trouvé.</p>}
            </div>
          )}

          {product && current && (
            <div className="space-y-3 rounded-md border p-3">
              <div className="flex items-center gap-3">
                <ProductThumb product={product} size={44} />
                <p className="min-w-0 flex-1 font-semibold leading-tight">{product.name.toUpperCase()}</p>
                <Button type="button" variant="ghost" size="sm" onClick={restart}><RotateCcw className="mr-1 h-4 w-4" />Autre produit</Button>
              </div>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm">
                <div className="rounded-md bg-muted p-2">
                  <p className="text-xs text-muted-foreground">Actuel</p>
                  <p className="font-medium">{current.locationId ? placeLabel(current, locations) : "Non rangé"}</p>
                </div>
                <ArrowRight className="h-5 w-5 text-muted-foreground" />
                <div className={cn("rounded-md p-2", target ? "bg-emerald-50 ring-1 ring-emerald-300" : "border border-dashed")}>
                  <p className="text-xs text-muted-foreground">Nouveau</p>
                  <p className="font-medium">{target?.locationId ? placeLabel(target, locations) : "Bipez l'étiquette…"}</p>
                </div>
              </div>

              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">Choisir à la main</summary>
                <div className="mt-2 space-y-2">
                  <div>
                    <Label className="text-xs">Emplacement</Label>
                    <Select value={target?.locationId || NONE} onValueChange={(v) => setTarget(v === NONE ? null : { locationId: v })}>
                      <SelectTrigger className="h-10"><SelectValue placeholder="Choisir…" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>Choisir…</SelectItem>
                        {locations.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {location && (location.aisleCount || location.rackCount || location.heightCount) ? (
                    <div className="grid grid-cols-3 gap-2">
                      <Select value={target?.aisle ?? NONE} onValueChange={(v) => setManual({ aisle: v === NONE ? undefined : v })}>
                        <SelectTrigger className="h-10" aria-label="Allée"><SelectValue placeholder="Allée" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Allée –</SelectItem>
                          {range(location.aisleCount).map((n) => { const a = String.fromCharCode(64 + n); return <SelectItem key={a} value={a}>{a}</SelectItem>; })}
                        </SelectContent>
                      </Select>
                      <Select value={target?.rack ? String(target.rack) : NONE} onValueChange={(v) => setManual({ rack: v === NONE ? undefined : Number(v) })}>
                        <SelectTrigger className="h-10" aria-label="Rack"><SelectValue placeholder="Rack" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Rack –</SelectItem>
                          {range(location.rackCount).map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <Select value={target?.height ? String(target.height) : NONE} onValueChange={(v) => setManual({ height: v === NONE ? undefined : Number(v) })}>
                        <SelectTrigger className="h-10" aria-label="Hauteur"><SelectValue placeholder="Hauteur" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Haut. –</SelectItem>
                          {range(location.heightCount).map((n) => <SelectItem key={n} value={String(n)}>{String(n).padStart(2, "0")}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}
                </div>
              </details>
              {!!product.lots?.length && (
                <p className="text-xs text-muted-foreground">Ce produit a plusieurs lots : seul le lot principal est déplacé (les autres se gèrent dans « Gérer »).</p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" className="h-11 w-full sm:w-auto" onClick={() => void confirm()} disabled={!product || !target?.locationId || unchanged || saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {unchanged ? "Déjà à cet emplacement" : "Confirmer le déplacement"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CameraScanDialog
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        onScan={(code) => {
          const result = handleCode(code);
          if (result.ok) setCameraOpen(false);
          return result;
        }}
      />
    </>
  );
}
