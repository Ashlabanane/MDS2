"use client";

import { useMemo, useRef, useState } from "react";
import { AlertTriangle, Camera, Check, CheckCircle2, Pencil, ScanLine, Warehouse, XCircle } from "lucide-react";
import type { Location, Product, Reception, ReceptionItem } from "@/lib/types";
import { api } from "@/lib/api";
import { runAction } from "@/lib/action";
import { findProductByBarcode } from "@/lib/barcode";
import { isTouchDevice, scanSignal } from "@/lib/scan";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DlcPicker } from "@/components/products/StockEditDialog";
import { CameraScanDialog, ProductThumb, QtyStepper, WORK_DIALOG_CLASS, type ScanResult } from "../shared/picking";

type ReceptionPreparationDialogProps = {
  reception: Reception;
  products: Product[];
  locations: Location[];
  onClose: () => void;
  onFinalize: (reception: Reception, updatedItems: ReceptionItem[]) => void;
};

type Draft = { productId: string; received: number; locationId: string; dlc?: Date };
type Feedback = { ok: boolean; text: string } | null;

export default function ReceptionPreparationDialog({ reception, products, locations, onClose, onFinalize }: ReceptionPreparationDialogProps) {
  // Pointages partagés (serveur) + changements locaux en attente : affichage immédiat, même hors ligne.
  const [localPrepared, setLocalPrepared] = useState<Record<string, boolean>>({});
  const prepared = useMemo(() => ({ ...(reception.preparedItems ?? {}), ...localPrepared }), [reception.preparedItems, localPrepared]);
  const [items, setItems] = useState<ReceptionItem[]>(reception.items);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hideDone, setHideDone] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const touch = useMemo(() => isTouchDevice(), []);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const locationName = (id?: string) => locations.find((l) => l.id === id)?.name;

  const setPrepared = async (productId: string, value: boolean) => {
    setLocalPrepared((prev) => ({ ...prev, [productId]: value }));
    const ok = await runAction(() => api.post(`/api/receptions/${reception.id}/prepared`, { productId, prepared: value }, { queueIfOffline: true }), {
      error: "Pointage non enregistré",
    });
    if (!ok) setLocalPrepared((prev) => ({ ...prev, [productId]: !value }));
  };

  const openEdit = (item: ReceptionItem) => {
    const product = productsById.get(item.productId);
    setDraft({
      productId: item.productId,
      received: item.receivedQuantity ?? item.quantity,
      locationId: item.locationId ?? product?.locationId ?? "",
      dlc: item.dlc ? new Date(item.dlc) : undefined,
    });
  };

  /** Quantité reçue, DLC et emplacement : enregistrés tout de suite pour ne rien perdre si la fenêtre se ferme. */
  const saveDraft = async () => {
    if (!draft) return;
    const next = items.map((item) =>
      item.productId === draft.productId
        ? { ...item, receivedQuantity: draft.received, dlc: draft.dlc?.toISOString(), locationId: draft.locationId || undefined }
        : item,
    );
    setItems(next);
    const productId = draft.productId;
    setDraft(null);
    if (!prepared[productId]) void setPrepared(productId, true);
    await runAction(() => api.patch(`/api/receptions/${reception.id}`, { items: next }, { queueIfOffline: true }), {
      error: "Modification non enregistrée",
    });
  };

  const handleScan = (code: string): ScanResult => {
    const product = findProductByBarcode(products, code.trim());
    const item = product ? items.find((i) => i.productId === product.id) : undefined;
    if (!product || !item) {
      const text = product ? `Absent de ce bon : ${product.name.toUpperCase()}` : `Code inconnu : ${code}`;
      setFeedback({ ok: false, text });
      return { ok: false, message: text };
    }
    if (item.quantity === 1) {
      void setPrepared(product.id, true);
      const text = `Pointé : ${product.name.toUpperCase()}`;
      setFeedback({ ok: true, text });
      return { ok: true, message: text };
    }
    setCameraOpen(false);
    openEdit(item);
    const text = `Vérifiez la quantité : ${product.name.toUpperCase()}`;
    setFeedback({ ok: true, text });
    return { ok: true, message: text };
  };

  const doneCount = items.filter((i) => prepared[i.productId]).length;
  const isComplete = items.length > 0 && doneCount === items.length;
  const partial = items.filter((i) => (i.receivedQuantity ?? i.quantity) < i.quantity);
  const visible = hideDone ? items.filter((i) => !prepared[i.productId]) : items;
  const draftProduct = draft ? productsById.get(draft.productId) : undefined;

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && (draft ? setDraft(null) : onClose())}>
        <DialogContent className={cn(WORK_DIALOG_CLASS, "sm:max-w-3xl")}>
          <DialogHeader className="shrink-0 space-y-2 pr-8 text-left">
            <DialogTitle className="truncate">Pointage : {reception.name || `réception n°${reception.number ?? reception.id.slice(0, 5)}`}</DialogTitle>
            <DialogDescription asChild>
              <div className="flex items-center gap-3">
              <span className="shrink-0 font-medium text-foreground tabular-nums">{doneCount}/{items.length} pointé{doneCount > 1 ? "s" : ""}</span>
              <Progress value={items.length ? (doneCount / items.length) * 100 : 0} className={cn("h-2", partial.length ? "[&>div]:bg-orange-500" : "[&>div]:bg-emerald-600")} />
              </div>
            </DialogDescription>
          </DialogHeader>

          <div className="flex shrink-0 gap-2">
            <div className="relative min-w-0 flex-1">
              <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={scanRef}
                placeholder="Douchette ou code + Entrée"
                className="h-11 pl-10 text-base"
                inputMode="numeric"
                autoFocus={!touch}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  const code = e.currentTarget.value;
                  e.currentTarget.value = "";
                  if (code.trim()) scanSignal(handleScan(code).ok);
                }}
              />
            </div>
            <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={() => setCameraOpen(true)} aria-label="Scanner avec la caméra">
              <Camera className="h-5 w-5" />
            </Button>
          </div>
          {feedback && (
            <p role="status" className={cn("flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium", feedback.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900")}>
              {feedback.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
              <span className="truncate">{feedback.text}</span>
            </p>
          )}
          <label className="flex shrink-0 items-center gap-2 text-sm">
            <Switch checked={hideDone} onCheckedChange={setHideDone} />
            Masquer les lignes pointées
          </label>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain">
            {visible.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">Tout est pointé.</p>}
            {visible.map((item) => {
              const product = productsById.get(item.productId);
              if (!product) return null;
              const isPrepared = !!prepared[item.productId];
              const received = item.receivedQuantity ?? item.quantity;
              const location = locationName(item.locationId ?? product.locationId);
              return (
                <div key={item.productId} className={cn("flex items-center gap-3 rounded-md border p-2", isPrepared ? "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30" : "bg-background")}>
                  <ProductThumb product={product} size={48} />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 font-semibold leading-tight">{product.name.toUpperCase()}</p>
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                      <span>
                        Attendu <strong className="text-base text-foreground">{item.quantity}</strong>
                      </span>
                      {received !== item.quantity && <span className="font-semibold text-orange-600">Reçu {received}</span>}
                      {location && (
                        <span className="inline-flex items-center gap-1">
                          <Warehouse className="h-3.5 w-3.5" />
                          {location}
                        </span>
                      )}
                      {item.dlc && <span>DLC {new Date(item.dlc).toLocaleDateString("fr-FR")}</span>}
                    </p>
                  </div>
                  <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={() => openEdit(item)} aria-label="Quantité, DLC et emplacement">
                    <Pencil className="h-5 w-5" />
                  </Button>
                  <Button
                    variant={isPrepared ? "secondary" : "default"}
                    size="icon"
                    className="h-11 w-11 shrink-0"
                    onClick={() => void setPrepared(item.productId, !isPrepared)}
                    aria-pressed={isPrepared}
                    aria-label={isPrepared ? "Annuler le pointage" : "Pointer"}
                  >
                    <Check className="h-5 w-5" />
                  </Button>
                </div>
              );
            })}
          </div>

          <DialogFooter className="shrink-0 flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:space-x-0">
            {partial.length > 0 && (
              <p className="flex items-center gap-2 text-sm text-orange-600 sm:mr-auto">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {partial.length} ligne{partial.length > 1 ? "s" : ""} reçue{partial.length > 1 ? "s" : ""} partiellement
              </p>
            )}
            <Button className="h-11 w-full sm:w-auto" disabled={!isComplete} onClick={() => setConfirmFinalize(true)}>
              {isComplete ? "Valider et entrer en stock" : `Reste ${items.length - doneCount} ligne${items.length - doneCount > 1 ? "s" : ""} à pointer`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {draft && draftProduct && (
        <Dialog open onOpenChange={(open) => !open && setDraft(null)}>
          <DialogContent className="max-h-[100dvh] overflow-y-auto">
            <DialogHeader className="pr-6 text-left">
              <DialogTitle className="leading-tight">{draftProduct.name.toUpperCase()}</DialogTitle>
              <DialogDescription>Attendu : {items.find((i) => i.productId === draft.productId)?.quantity} – stock actuel : {draftProduct.stock}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <Label>Quantité reçue</Label>
                <QtyStepper value={draft.received} onChange={(received) => setDraft({ ...draft, received })} label={draftProduct.name} />
              </div>
              <div className="space-y-1">
                <Label>DLC</Label>
                <DlcPicker value={draft.dlc} onChange={(dlc) => setDraft({ ...draft, dlc })} disabled={false} />
              </div>
              <div className="space-y-1">
                <Label>Emplacement</Label>
                <Select value={draft.locationId} onValueChange={(locationId) => setDraft({ ...draft, locationId })}>
                  <SelectTrigger className="h-11"><SelectValue placeholder="Choisir un emplacement" /></SelectTrigger>
                  <SelectContent>{locations.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent>
                </Select>
                {draftProduct.stock > 0 && draftProduct.locationId && draft.locationId && draft.locationId !== draftProduct.locationId && (
                  <p className="text-sm text-amber-700">
                    Du stock existe déjà en « {locationName(draftProduct.locationId)} » : l&apos;emplacement par défaut du produit changera.
                  </p>
                )}
              </div>
            </div>
            <DialogFooter className="flex-row gap-2">
              <Button variant="outline" className="h-11 flex-1 sm:flex-none" onClick={() => setDraft(null)}>Annuler</Button>
              <Button className="h-11 flex-1 sm:flex-none" onClick={() => void saveDraft()}>Enregistrer et pointer</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <CameraScanDialog open={cameraOpen} onOpenChange={setCameraOpen} onScan={handleScan} />

      <AlertDialog open={confirmFinalize} onOpenChange={setConfirmFinalize}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Entrer la réception en stock ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le stock de {items.length} produit{items.length > 1 ? "s" : ""} sera augmenté des quantités reçues. En cas d&apos;erreur, elle pourra être annulée depuis les réceptions validées.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Revenir</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onFinalize(reception, items);
                onClose();
              }}
            >
              Valider
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
