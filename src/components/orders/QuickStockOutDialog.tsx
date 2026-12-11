"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import { ArrowUpFromLine, Camera, ImagePlus, Loader2, Trash2, X } from "lucide-react";
import { PROOF_REASONS, type Client, type Product, type QuickOutReason } from "@/lib/types";
import { api } from "@/lib/api";
import { runAction } from "@/lib/action";
import { findProductByBarcode } from "@/lib/barcode";
import { scanSignal } from "@/lib/scan";
import { uploadPhoto } from "@/lib/photo";
import { cn } from "@/lib/utils";
import { CameraScanDialog, PackToggle, ProductThumb, QtyStepper, SearchField, StockHint, useProductSearch, type ScanResult } from "@/components/shared/picking";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Line = { product: Product; quantity: number; asUnits: boolean };

const REASONS: { value: QuickOutReason; hint: string }[] = [
  { value: "Magasin", hint: "Pris pour la boutique" },
  { value: "Client", hint: "Sortie pour un client" },
  { value: "Casse", hint: "Produit cassé – photo obligatoire" },
  { value: "Perte", hint: "Produit perdu ou périmé – photo obligatoire" },
];

/**
 * Sortie de stock rapide (onglet Commandes) : produits pris dans le stock hors commande.
 * Le motif est obligatoire ; une casse ou une perte exige au moins une photo et une explication.
 */
export default function QuickStockOutDialog({
  open,
  onOpenChange,
  products,
  clients,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  clients: Client[];
  onDone: () => void;
}) {
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [reason, setReason] = useState<QuickOutReason | null>(null);
  const [clientId, setClientId] = useState("");
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const search = useProductSearch(products, query);
  const shown = useMemo(() => search.results.slice(0, 30), [search.results]);
  const clientOptions = useMemo(
    () => [...clients].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.id, label: c.name })),
    [clients],
  );
  const needsProof = !!reason && PROOF_REASONS.includes(reason);

  const reset = () => {
    setQuery("");
    setLines([]);
    setReason(null);
    setClientId("");
    setNote("");
    setPhotos([]);
    setMessage(null);
  };

  const add = (product: Product) => {
    setLines((prev) => {
      const index = prev.findIndex((l) => l.product.id === product.id);
      if (index > -1) return prev.map((l, i) => (i === index ? { ...l, quantity: l.quantity + 1 } : l));
      return [...prev, { product, quantity: 1, asUnits: false }];
    });
    setQuery("");
    setMessage({ ok: true, text: `Ajouté : ${product.name.toUpperCase()}` });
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

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    const urls = await runAction(() => Promise.all([...files].map(uploadPhoto)), { error: "Envoi de la photo impossible" });
    setUploading(false);
    if (urls) setPhotos((prev) => [...prev, ...urls].slice(0, 10));
    if (photoRef.current) photoRef.current.value = "";
  };

  const overStock = lines.filter((l) => packsOf(l) > Math.max(0, l.product.stock) + 1e-9);
  const missing: string[] = [];
  if (!lines.length) missing.push("au moins un produit");
  if (!reason) missing.push("le motif");
  if (reason === "Client" && !clientId) missing.push("le client");
  if (needsProof && !photos.length) missing.push("une photo");
  if (needsProof && note.trim().length < 3) missing.push("l'explication");
  if (overStock.length) missing.push("des quantités disponibles en stock");
  const valid = missing.length === 0;

  const submit = async () => {
    if (!valid || !reason) return;
    setSaving(true);
    const ok = await runAction(
      () =>
        api.post("/api/stock/quick", {
          direction: "out",
          reason,
          clientId: reason === "Client" ? clientId : undefined,
          note: note.trim() || undefined,
          photos: needsProof ? photos : undefined,
          items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity, asUnits: l.product.isPack ? l.asUnits : undefined })),
        }),
      { error: "Sortie de stock impossible" },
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
        <DialogContent className="flex max-h-[100dvh] max-w-2xl flex-col gap-3 border-t-4 border-t-orange-500">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-orange-700">
              <ArrowUpFromLine className="h-5 w-5" />Sortie de stock rapide
            </DialogTitle>
            <DialogDescription>Produits pris dans le stock hors commande. Les DLC les plus proches sortent en premier.</DialogDescription>
          </DialogHeader>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Motif</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {REASONS.map((r) => (
                <Button
                  key={r.value}
                  type="button"
                  variant={reason === r.value ? "default" : "outline"}
                  className="h-auto flex-col items-start whitespace-normal py-2 text-left"
                  onClick={() => setReason(r.value)}
                  aria-pressed={reason === r.value}
                >
                  <span className="font-semibold">{r.value}</span>
                  <span className="text-xs font-normal opacity-80">{r.hint}</span>
                </Button>
              ))}
            </div>
          </fieldset>

          {reason === "Client" && (
            <div className="space-y-1">
              <Label>Client</Label>
              <Combobox options={clientOptions} value={clientId} onChange={setClientId} placeholder="Choisir un client…" />
            </div>
          )}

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
              placeholder="Nom, code-barres ou douchette…"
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
            <ul className="space-y-2 pr-2" aria-label="Produits sortis">
              {lines.map((line, index) => {
                const { product } = line;
                const after = Math.round((product.stock - packsOf(line)) * 100) / 100;
                return (
                  <li key={product.id} className={cn("space-y-2 rounded-md border p-2", after < 0 && "border-red-300 bg-red-50")}>
                    <div className="flex items-center gap-2">
                      <ProductThumb product={product} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-semibold leading-tight">{product.name.toUpperCase()}</p>
                        <p className="text-xs text-muted-foreground">
                          Stock {product.stock} → <span className={cn("font-semibold", after < 0 ? "text-destructive" : "text-foreground")}>{after}</span>
                          {product.isPack && " pack(s)"}
                          {after < 0 && " – stock insuffisant"}
                        </p>
                      </div>
                      <QtyStepper value={line.quantity} onChange={(q) => (q <= 0 ? remove(index) : update(index, { quantity: q }))} label={product.name} />
                      <Button type="button" variant="ghost" size="icon" className="h-10 w-10" onClick={() => remove(index)} aria-label={`Retirer ${product.name}`}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    {product.isPack && (
                      <div className="sm:pl-12">
                        <PackToggle product={product} asUnits={line.asUnits} onChange={(asUnits) => update(index, { asUnits })} />
                      </div>
                    )}
                  </li>
                );
              })}
              {lines.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">Scannez ou recherchez les produits sortis.</li>}
            </ul>
          </ScrollArea>

          {needsProof && (
            <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-2">
              <p className="text-sm font-medium text-amber-900">Preuve de la {reason === "Casse" ? "casse" : "perte"} : au moins une photo et une explication.</p>
              <div className="flex flex-wrap items-center gap-2">
                {photos.map((url) => (
                  <div key={url} className="relative">
                    <Image src={url} alt="Photo justificative" width={64} height={64} className="h-16 w-16 rounded-md object-cover" />
                    <button
                      type="button"
                      className="absolute -right-1.5 -top-1.5 rounded-full bg-background p-0.5 shadow"
                      onClick={() => setPhotos((prev) => prev.filter((p) => p !== url))}
                      aria-label="Retirer la photo"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                <Button type="button" variant="outline" className="h-16" onClick={() => photoRef.current?.click()} disabled={uploading}>
                  {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}
                  Ajouter une photo
                </Button>
                <input ref={photoRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void addPhotos(e.target.files)} />
              </div>
            </div>
          )}
          <div>
            <Label htmlFor="quick-out-note" className="text-xs">
              {needsProof ? "Explication (obligatoire)" : "Précision (facultatif)"}
            </Label>
            <Textarea id="quick-out-note" rows={needsProof ? 2 : 1} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[2.5rem]" />
          </div>

          <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
            <span className="text-xs text-muted-foreground">{valid ? `${lines.length} produit${lines.length > 1 ? "s" : ""}` : `Manque : ${missing.join(", ")}`}</span>
            <Button type="button" className="bg-orange-600 hover:bg-orange-700" onClick={() => void submit()} disabled={!valid || saving || uploading}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Sortir du stock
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
