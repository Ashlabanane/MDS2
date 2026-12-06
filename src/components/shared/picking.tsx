"use client";

import { useDeferredValue, useEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { Check, Minus, Plus, Search, X } from "lucide-react";
import type { Product } from "@/lib/types";
import { findProductByBarcode } from "@/lib/barcode";
import { createScanFilter, scanSignal } from "@/lib/scan";
import { cn, normalizeString } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const BarcodeScanner = dynamic(() => import("@/components/products/BarcodeScanner"), { ssr: false });

/**
 * Briques communes aux écrans de saisie (création de commande, réception) :
 * recherche rapide, liste limitée, quantités tactiles et onglets mobiles.
 */

/** Classes d'une fenêtre de travail : plein écran sur téléphone, large sur ordinateur. */
export const WORK_DIALOG_CLASS =
  "flex h-[100dvh] max-h-[100dvh] max-w-none flex-col gap-3 rounded-none p-3 sm:h-[90vh] sm:max-w-5xl sm:rounded-lg sm:p-6";

export function QtyStepper({
  value,
  onChange,
  label,
  className,
  autoFocus,
  onConfirm,
}: {
  value: number;
  onChange: (quantity: number) => void;
  label: string;
  className?: string;
  /** Place le curseur dans le champ quantité (valeur sélectionnée, prête à être remplacée). */
  autoFocus?: boolean;
  /** Bouton ✓ (et touche Entrée) : valide la quantité puis rend la main à l'appelant (ex. retour à la recherche). */
  onConfirm?: () => void;
}) {
  // Saisie libre : un champ vide ou « 0 » en cours de frappe ne supprime pas la ligne avant la sortie du champ.
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (raw: string) => {
    const n = Math.max(0, Math.floor(Number(raw)));
    if (raw !== "" && !isNaN(n)) onChange(n);
  };
  return (
    <div className={cn("flex shrink-0 items-center", className)}>
      <Button type="button" variant="outline" size="icon" className="h-10 w-10 rounded-r-none" onClick={() => onChange(Math.max(0, value - 1))} aria-label={`Retirer un ${label}`}>
        <Minus className="h-4 w-4" />
      </Button>
      <Input
        type="number"
        inputMode="numeric"
        min={0}
        value={draft ?? String(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (raw !== "" && Number(raw) > 0) commit(raw);
        }}
        onBlur={() => {
          if (draft !== null) commit(draft === "" ? String(value) : draft);
          setDraft(null);
        }}
        autoFocus={autoFocus}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          e.currentTarget.blur();
          onConfirm?.();
        }}
        className="h-10 w-14 rounded-none border-x-0 px-1 text-center text-base tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        aria-label={`Quantité ${label}`}
      />
      <Button type="button" variant="outline" size="icon" className="h-10 w-10 rounded-l-none" onClick={() => onChange(value + 1)} aria-label={`Ajouter un ${label}`}>
        <Plus className="h-4 w-4" />
      </Button>
      {onConfirm && (
        <Button
          type="button"
          size="icon"
          className="ml-2 h-10 w-10"
          // mousedown avant le blur : la quantité en cours de frappe est d'abord enregistrée.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (draft !== null) commit(draft === "" ? String(value) : draft);
            setDraft(null);
            onConfirm();
          }}
          aria-label={`Valider la quantité ${label} et revenir à la recherche`}
        >
          <Check className="h-5 w-5" />
        </Button>
      )}
    </div>
  );
}

export type ProductSearch = { results: Product[]; exact: Product | null; active: boolean };

/**
 * Recherche par code-barres exact ou par mots du nom (dans n'importe quel ordre).
 * Les noms sont normalisés une seule fois et la saisie est différée pour rester fluide.
 */
export function useProductSearch(products: Product[], query: string, barcodePool: Product[] = products): ProductSearch {
  const deferred = useDeferredValue(query);
  const index = useMemo(() => products.map((product) => ({ product, name: normalizeString(product.name) })), [products]);
  return useMemo(() => {
    const q = deferred.trim();
    if (q.length < 2) return { results: [], exact: null, active: false };
    const exact = findProductByBarcode(barcodePool, q) ?? null;
    if (exact) return { results: [exact], exact, active: true };
    const tokens = normalizeString(q).split(/\s+/).filter(Boolean);
    const first = tokens[0] ?? "";
    const results = index
      .filter((entry) => tokens.every((t) => entry.name.includes(t)))
      // Les noms qui commencent par le premier mot passent devant.
      .sort((a, b) => Number(b.name.startsWith(first)) - Number(a.name.startsWith(first)) || a.name.localeCompare(b.name))
      .map((entry) => entry.product);
    return { results, exact: null, active: true };
  }, [deferred, index, barcodePool]);
}

/** Affiche les `pageSize` premiers éléments puis un bouton « Afficher plus » : la liste reste rapide même avec 2 000 produits. */
export function LimitedList<T>({
  items,
  render,
  resetKey,
  pageSize = 30,
  className,
}: {
  items: T[];
  render: (item: T) => ReactNode;
  resetKey: unknown;
  pageSize?: number;
  className?: string;
}) {
  const [limit, setLimit] = useState(pageSize);
  useEffect(() => setLimit(pageSize), [resetKey, pageSize]);
  return (
    <div className={className}>
      {items.slice(0, limit).map(render)}
      {items.length > limit && (
        <Button type="button" variant="ghost" className="mt-1 w-full" onClick={() => setLimit((n) => n + pageSize * 2)}>
          Afficher plus ({items.length - limit} restant{items.length - limit > 1 ? "s" : ""})
        </Button>
      )}
    </div>
  );
}

export function SearchField({
  value,
  onChange,
  onEnter,
  inputRef,
  placeholder = "Nom ou code-barres…",
  autoFocus,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  onEnter?: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement>;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        placeholder={placeholder}
        className="h-11 pl-10 pr-10 text-base [&::-webkit-search-cancel-button]:hidden"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter(e.currentTarget.value);
          }
        }}
      />
      {value && (
        <Button type="button" variant="ghost" size="icon" className="absolute right-0.5 top-1/2 h-10 w-10 -translate-y-1/2" onClick={() => onChange("")} aria-label="Effacer la recherche">
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

export function ProductThumb({ product, onZoom, size = 44 }: { product: Product; onZoom?: (product: Product) => void; size?: number }) {
  const img = <Image src={product.image} alt="" width={size} height={size} className="aspect-square shrink-0 rounded-md bg-muted object-cover" style={{ width: size, height: size }} />;
  if (!onZoom) return img;
  return (
    <button type="button" className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onZoom(product)} aria-label={`Fiche de ${product.name}`}>
      {img}
    </button>
  );
}

export function StockHint({ stock }: { stock: number }) {
  return (
    <span className={cn("tabular-nums", stock <= 0 ? "font-semibold text-destructive" : "text-muted-foreground")}>
      Stock {stock}
    </span>
  );
}

/** Onglets affichés uniquement sur téléphone pour basculer entre recherche et liste. */
export function MobilePanelTabs<T extends string>({
  value,
  onChange,
  tabs,
}: {
  value: T;
  onChange: (value: T) => void;
  tabs: { id: T; label: string; count?: number }[];
}) {
  return (
    <div className="grid shrink-0 gap-1 rounded-lg bg-muted p-1 md:hidden" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }} role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            "flex h-10 items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors",
            value === tab.id ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span
              className={cn(
                "min-w-6 rounded-full px-2 text-xs tabular-nums",
                value === tab.id ? "bg-primary-foreground text-primary" : tab.count ? "bg-primary text-primary-foreground" : "bg-muted-foreground/20",
              )}
            >
              {tab.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export type ScanResult = { ok: boolean; message: string };

/**
 * Scan caméra en continu : la fenêtre reste ouverte, chaque lecture est
 * confirmée par un bip et un message, les relectures immédiates sont ignorées.
 */
export function CameraScanDialog({ open, onOpenChange, onScan }: { open: boolean; onOpenChange: (open: boolean) => void; onScan: (code: string) => ScanResult }) {
  const [last, setLast] = useState<ScanResult | null>(null);
  const filter = useMemo(() => createScanFilter(), []);
  useEffect(() => {
    if (!open) setLast(null);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[100dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Scanner avec la caméra</DialogTitle>
          <DialogDescription>Visez les codes-barres les uns après les autres.</DialogDescription>
        </DialogHeader>
        {open && (
          <BarcodeScanner
            onScan={(code) => {
              if (!filter(code)) return;
              const result = onScan(code);
              scanSignal(result.ok);
              setLast(result);
            }}
          />
        )}
        <p role="status" className={cn("min-h-10 rounded-md px-3 py-2 text-sm font-medium", !last ? "text-muted-foreground" : last.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900")}>
          {last?.message ?? "En attente d'un code…"}
        </p>
        <DialogFooter>
          <Button className="w-full sm:w-auto" onClick={() => onOpenChange(false)}>Terminé</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pack ou unité, pour les produits vendus en carton. */
export function PackToggle({ product, asUnits, onChange }: { product: Product; asUnits: boolean; onChange: (asUnits: boolean) => void }) {
  if (!product.isPack) return null;
  return (
    <div className="inline-flex shrink-0 rounded-md border p-0.5 text-xs" role="group" aria-label="Conditionnement">
      {[
        { units: false, label: `Pack ×${product.packQuantity ?? "?"}` },
        { units: true, label: "Unité" },
      ].map((opt) => (
        <button
          key={opt.label}
          type="button"
          aria-pressed={asUnits === opt.units}
          onClick={() => onChange(opt.units)}
          className={cn("h-7 rounded px-2 font-medium", asUnits === opt.units ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
