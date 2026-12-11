"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import useSWR from "swr";
import { parseISO } from "date-fns";
import { AlertTriangle, ArrowLeft, Camera, Check, CheckCircle2, Layers, Loader2, Pencil, PlusCircle, ScanLine, Trash2, Truck, Undo2, Warehouse, XCircle } from "lucide-react";
import type { Location, Order, OrderItem, Product } from "@/lib/types";
import { planPallets } from "@/lib/pallets";
import { lotLabel, lotViews } from "@/lib/lots";
import { useAuth } from "@/hooks/useAuth";
import { useData } from "@/contexts/DataContext";
import { api, fetcher } from "@/lib/api";
import { runAction } from "@/lib/action";
import { findProductByBarcode } from "@/lib/barcode";
import { isTouchDevice, scanSignal } from "@/lib/scan";
import { CameraScanDialog, PackToggle, ProductThumb, QtyStepper, SearchField, StockHint, useProductSearch, type ScanResult } from "@/components/shared/picking";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DlcPicker } from "@/components/products/StockEditDialog";
import FullPageLoader from "@/components/layout/FullPageLoader";
import ProductDetailDialog from "@/components/products/ProductDetailDialog";

type ScanFeedback = { ok: boolean; title: string; detail?: string } | null;
type PrepView = "location" | "pallet";

const VIEW_KEY = "mds-prepare-view";
const itemKey = (item: Pick<OrderItem, "productId" | "orderAsUnits">) => `${item.productId}-${!!item.orderAsUnits}`;
const kg = (grams: number) => `${(grams / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} kg`;

const locationCode = (p: Product) =>
  p.aisle || p.rack || p.height ? `${p.aisle ?? ""}${p.rack ?? ""}${p.height ? String(p.height).padStart(2, "0") : ""}` : "—";

/** Saisie rapide du poids et de la quantité par palette, pour placer un produit en mode palette. */
function PalletDataDialog({ product, onClose, onSave }: { product: Product; onClose: () => void; onSave: (patch: Partial<Product>) => void }) {
  const [weight, setWeight] = useState(product.weight ? String(product.weight) : "");
  const [perPallet, setPerPallet] = useState(product.itemsPerPallet ? String(product.itemsPerPallet) : "");
  const valid = Number(weight) > 0 && Number(perPallet) > 0;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{product.name.toUpperCase()}</DialogTitle>
          <DialogDescription>Ces deux valeurs permettent de placer le produit sur une palette. Elles sont enregistrées sur la fiche produit.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) onSave({ weight: Number(weight), itemsPerPallet: Number(perPallet) });
          }}
        >
          <div>
            <Label htmlFor="pallet-weight">Poids d&apos;une unité (g)</Label>
            <Input id="pallet-weight" type="number" min={1} step="any" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} className="h-12 text-lg" autoFocus />
          </div>
          <div>
            <Label htmlFor="pallet-qty">{product.isPack ? "Cartons" : "Articles"} pour remplir une palette</Label>
            <Input id="pallet-qty" type="number" min={1} step="any" inputMode="numeric" value={perPallet} onChange={(e) => setPerPallet(e.target.value)} className="h-12 text-lg" />
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={!valid}>Enregistrer</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Ordre de parcours dans l'entrepôt : allée, rack, hauteur, puis nom. */
const pickingOrder = (a?: Product, b?: Product) =>
  (a?.aisle ?? "~").localeCompare(b?.aisle ?? "~") ||
  (a?.rack ?? 999) - (b?.rack ?? 999) ||
  (a?.height ?? 999) - (b?.height ?? 999) ||
  (a?.name ?? "").localeCompare(b?.name ?? "");

type AddChange = { product: Product; asUnits: boolean; quantity: number };

/**
 * Ajout de produits à la commande : la fenêtre reste ouverte pour enchaîner plusieurs références.
 * Recherche par nom ou code-barres (douchette / caméra) ; chaque ✓ enregistre la ligne et revient à la recherche.
 */
function ProductSearchDialog({
  products,
  items,
  onApply,
  onDone,
}: {
  products: Product[];
  items: OrderItem[];
  onApply: (changes: AddChange[]) => void;
  onDone: () => void;
}) {
  const [query, setQuery] = useState("");
  const [unitChoice, setUnitChoice] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<Record<string, AddChange>>({});
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [addedCount, setAddedCount] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const search = useProductSearch(products, query);

  const keyOf = (productId: string, asUnits: boolean) => `${productId}|${asUnits ? "u" : "p"}`;
  const orderQty = (productId: string, asUnits: boolean) =>
    items.find((i) => i.productId === productId && !!i.orderAsUnits === asUnits)?.originalQuantity ?? 0;
  const qtyOf = (product: Product, asUnits: boolean) => pending[keyOf(product.id, asUnits)]?.quantity ?? orderQty(product.id, asUnits);

  // Les quantités modifiées mais pas encore validées sont enregistrées à la fermeture de la fenêtre.
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const onApplyRef = useRef(onApply);
  onApplyRef.current = onApply;
  useEffect(
    () => () => {
      const left = Object.values(pendingRef.current);
      if (left.length) onApplyRef.current(left);
    },
    [],
  );

  const commit = (key: string) => {
    const change = pending[key];
    if (!change) return;
    onApply([change]);
    if (change.quantity > 0) setAddedCount((n) => n + 1);
    setPending((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const backToSearch = () => {
    setQuery("");
    setFocusKey(null);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  const setQty = (product: Product, asUnits: boolean, quantity: number) =>
    setPending((prev) => ({ ...prev, [keyOf(product.id, asUnits)]: { product, asUnits, quantity: Math.max(0, quantity) } }));

  /** Code-barres lu : le produit s'affiche (en pack par défaut), la quantité reste à saisir. */
  const showByBarcode = (raw: string): ScanResult => {
    const code = raw.trim();
    const product = findProductByBarcode(products, code);
    setQuery(code);
    if (!product) {
      setMessage({ ok: false, text: `Code inconnu : ${code}` });
      return { ok: false, message: `Code inconnu : ${code}` };
    }
    setMessage(null);
    if (product.isPack) setUnitChoice((prev) => ({ ...prev, [product.id]: false }));
    setFocusKey(product.id);
    return { ok: true, message: product.name.toUpperCase() };
  };

  const handleEnter = (value: string) => {
    const code = value.trim();
    if (/^\d{6,14}$/.test(code)) {
      scanSignal(showByBarcode(code).ok);
      return;
    }
    if (search.results.length === 1) setFocusKey(search.results[0].id);
  };

  const shown = search.results.slice(0, 50);

  useEffect(() => {
    if (!focusKey || !shown.some((p) => p.id === focusKey)) return;
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-add-row="${focusKey}"] [data-focus-target]`)?.focus();
      setFocusKey(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusKey, shown]);

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex gap-2">
        <SearchField
          value={query}
          onChange={(v) => { setQuery(v); setMessage(null); }}
          onEnter={handleEnter}
          inputRef={searchRef}
          autoFocus
          placeholder="Nom, code-barres ou douchette…"
        />
        <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={() => setCameraOpen(true)} aria-label="Scanner avec la caméra">
          <Camera className="h-5 w-5" />
        </Button>
      </div>
      {message && <p className={cn("rounded-md px-3 py-2 text-sm font-medium", message.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900")}>{message.text}</p>}
      <ScrollArea className="h-72">
        <div className="space-y-1 pr-2">
          {shown.map((p) => {
            const asUnits = p.isPack ? (unitChoice[p.id] ?? false) : true;
            const key = keyOf(p.id, asUnits);
            const quantity = qtyOf(p, asUnits);
            const inOrder = orderQty(p.id, asUnits) > 0;
            const editing = key in pending || inOrder;
            return (
              <div key={p.id} data-add-row={p.id} className={cn("flex items-center gap-2 rounded-md border p-2", inOrder && "bg-primary/5")}>
                <ProductThumb product={p} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-semibold leading-tight">{p.name.toUpperCase()}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <StockHint stock={p.stock} />
                    <PackToggle product={p} asUnits={asUnits} onChange={(v) => setUnitChoice((prev) => ({ ...prev, [p.id]: v }))} />
                  </div>
                </div>
                {editing ? (
                  <QtyStepper
                    value={quantity}
                    onChange={(q) => setQty(p, asUnits, q)}
                    label={p.name}
                    onConfirm={() => {
                      commit(key);
                      backToSearch();
                    }}
                  />
                ) : (
                  <Button type="button" data-focus-target className="h-10 shrink-0" onClick={() => setQty(p, asUnits, 1)}>
                    Ajouter
                  </Button>
                )}
              </div>
            );
          })}
          {query.trim().length >= 2 && shown.length === 0 && <p className="pt-8 text-center text-muted-foreground">Aucun produit trouvé.</p>}
          {query.trim().length < 2 && <p className="pt-8 text-center text-sm text-muted-foreground">Scannez un code ou tapez au moins 2 lettres.</p>}
        </div>
      </ScrollArea>
      <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
        <span className="text-sm text-muted-foreground">{addedCount > 0 ? `${addedCount} ligne${addedCount > 1 ? "s" : ""} enregistrée${addedCount > 1 ? "s" : ""}` : ""}</span>
        <Button type="button" onClick={onDone}>Terminer</Button>
      </DialogFooter>
      <CameraScanDialog
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        onScan={(code) => {
          const result = showByBarcode(code);
          if (result.ok) setCameraOpen(false);
          return result;
        }}
      />
    </div>
  );
}

function EditItemDialog({
  item,
  product,
  locations,
  onClose,
  onSave,
  onReport,
}: {
  item: OrderItem;
  product: Product;
  locations: Location[];
  onClose: () => void;
  onSave: (itemUpdates: Partial<OrderItem>, productUpdates: Partial<Product>) => void;
  onReport: () => void;
}) {
  const [delivered, setDelivered] = useState(String(item.deliveredQuantity ?? item.originalQuantity));
  const [stock, setStock] = useState(String(product.stock));
  const [dlc, setDlc] = useState<Date | undefined>(item.dlc ? parseISO(item.dlc) : product.dlc ? parseISO(product.dlc) : undefined);
  const [locationId, setLocationId] = useState(item.locationId ?? product.locationId ?? "");
  const [aisle, setAisle] = useState(item.aisle ?? product.aisle ?? "");
  const [rack, setRack] = useState<number | undefined>(item.rack ?? product.rack);
  const [height, setHeight] = useState<number | undefined>(item.height ?? product.height);
  const deliveredCount = Math.max(0, Math.floor(Number(delivered) || 0));
  const [weights, setWeights] = useState<string[]>(() => (item.actualWeights ?? []).map(String));
  const location = locations.find((l) => l.id === locationId);
  const range = (n?: number) => Array.from({ length: n ?? 0 }, (_, i) => i + 1);

  const save = () => {
    const newStock = Number(stock);
    onSave(
      {
        deliveredQuantity: Number(delivered),
        dlc: dlc?.toISOString(),
        locationId: locationId || undefined,
        aisle: aisle || undefined,
        rack,
        height,
        actualWeights: product.isPricePerKg ? Array.from({ length: deliveredCount }, (_, i) => parseFloat(weights[i] ?? "") || 0) : undefined,
      },
      {
        ...(newStock !== product.stock && !isNaN(newStock) ? { stock: newStock } : {}),
        ...(locationId && locationId !== product.locationId ? { locationId } : {}),
        ...(aisle !== (product.aisle ?? "") ? { aisle } : {}),
        ...(rack !== product.rack ? { rack } : {}),
        ...(height !== product.height ? { height } : {}),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{product.name.toUpperCase()}</DialogTitle>
          <DialogDescription>
            Commandé : {item.originalQuantity}
            {product.isPack && (item.orderAsUnits ? " unité(s) – à l'unité, pas le carton" : ` pack(s) de ${product.packQuantity}`)} – stock actuel : {product.stock}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="delivered">Quantité livrée</Label>
              <Input id="delivered" type="number" min={0} value={delivered} onChange={(e) => setDelivered(e.target.value)} className="h-12 text-lg" autoFocus />
            </div>
            <div>
              <Label htmlFor="stock">Stock constaté</Label>
              <Input id="stock" type="number" value={stock} onChange={(e) => setStock(e.target.value)} className="h-12 text-lg" />
            </div>
          </div>
          {product.isPricePerKg && (
            <div>
              <Label>Poids réel par colis (kg)</Label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {Array.from({ length: deliveredCount }).map((_, i) => (
                  <Input key={i} type="number" step="any" placeholder={`Colis ${i + 1}`} value={weights[i] ?? ""}
                    onChange={(e) => setWeights((prev) => { const next = [...prev]; next[i] = e.target.value; return next; })} />
                ))}
              </div>
            </div>
          )}
          <div>
            <Label>DLC</Label>
            <DlcPicker value={dlc} onChange={setDlc} disabled={false} />
          </div>
          <div>
            <Label>Emplacement</Label>
            <Select value={locationId} onValueChange={(v) => { setLocationId(v); setAisle(""); setRack(undefined); setHeight(undefined); }}>
              <SelectTrigger><SelectValue placeholder="Choisir…" /></SelectTrigger>
              <SelectContent>{locations.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {location && (
            <div className="grid grid-cols-3 gap-2">
              <Select value={aisle} onValueChange={setAisle}>
                <SelectTrigger aria-label="Allée"><SelectValue placeholder="Allée" /></SelectTrigger>
                <SelectContent>{range(location.aisleCount).map((n) => { const a = String.fromCharCode(64 + n); return <SelectItem key={a} value={a}>{a}</SelectItem>; })}</SelectContent>
              </Select>
              <Select value={rack?.toString() ?? ""} onValueChange={(v) => setRack(parseInt(v))}>
                <SelectTrigger aria-label="Rack"><SelectValue placeholder="Rack" /></SelectTrigger>
                <SelectContent>{range(location.rackCount).map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={height?.toString() ?? ""} onValueChange={(v) => setHeight(parseInt(v))}>
                <SelectTrigger aria-label="Hauteur"><SelectValue placeholder="Hauteur" /></SelectTrigger>
                <SelectContent>{range(location.heightCount).map((n) => <SelectItem key={n} value={String(n)}>{String(n).padStart(2, "0")}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline"><Undo2 className="mr-2 h-4 w-4" />Reporter</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reporter {product.name.toUpperCase()} ?</AlertDialogTitle>
                <AlertDialogDescription>
                  La ligne est retirée de cette commande et ajoutée au panier en cours, pour une prochaine commande.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction onClick={onReport}>Reporter</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>Annuler</Button>
            <Button onClick={save}>Enregistrer</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function PrepareOrderPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const router = useRouter();
  const { userRole } = useAuth();
  const { products, locations, suppliers, settings, refresh, isLoading: dataLoading } = useData();
  // Zones repliées par l'utilisateur (toutes ouvertes par défaut, même si les produits arrivent après la commande).
  // Zones (emplacements) repliées par défaut : on ouvre celle que l'on prépare.
  const [expanded, setExpanded] = useState<string[]>([]);
  const backUrl = "/?tab=orders&orderStatus=Valid%C3%A9";

  // Rafraîchi toutes les 5 s : plusieurs préparateurs peuvent travailler sur la même commande.
  const { data: order, error, mutate } = useSWR<Order>(`/api/orders/${orderId}`, fetcher, { refreshInterval: 5000 });
  const [localPrepared, setLocalPrepared] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<OrderItem | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [deleteMode, setDeleteMode] = useState(false);
  const [scanMode, setScanMode] = useState(true);
  const [feedback, setFeedback] = useState<ScanFeedback>(null);
  // Le message de scan (Préparé, absent de la commande…) s'efface tout seul après quelques secondes.
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 3000);
    return () => clearTimeout(timer);
  }, [feedback]);
  const [delivering, setDelivering] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  // Lignes masquées : figées au moment où l'on active le masquage. Une ligne cochée ensuite reste visible
  // (on voit tout de suite une erreur de pointage) jusqu'à ce que l'on réactive le masquage.
  const [hiddenKeys, setHiddenKeys] = useState<Set<string> | null>(null);
  const [view, setView] = useState<PrepView>("location");
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === "pallet") setView("pallet");
    } catch {
      /* stockage indisponible */
    }
  }, []);
  const changeView = (next: PrepView) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* stockage indisponible */
    }
  };
  const [palletDataFor, setPalletDataFor] = useState<Product | null>(null);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  // Sur téléphone, on ne redonne pas le focus au champ : cela ouvrirait le clavier à chaque action.
  const touch = useMemo(() => isTouchDevice(), []);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const items = useMemo(() => order?.items ?? [], [order?.items]);
  const prepared = useMemo(() => ({ ...(order?.preparedItems ?? {}), ...localPrepared }), [order?.preparedItems, localPrepared]);

  const focusScan = useCallback(() => {
    if (scanMode && !touch) window.setTimeout(() => scanRef.current?.focus(), 50);
  }, [scanMode, touch]);
  useEffect(() => {
    if (!editing && !addOpen) focusScan();
  }, [editing, addOpen, focusScan]);

  const saveItems = useCallback(
    async (next: OrderItem[]) => {
      if (!order) return;
      await mutate({ ...order, items: next }, { revalidate: false });
      const ok = await runAction(() => api.patch(`/api/orders/${order.id}`, { items: next }, { queueIfOffline: true }), {
        quietOffline: true,
        error: "Modification de la commande non enregistrée",
      });
      void mutate();
      return ok;
    },
    [order, mutate],
  );

  const togglePrepared = useCallback(
    async (productId: string, value?: boolean) => {
      const next = value ?? !prepared[productId];
      setLocalPrepared((prev) => ({ ...prev, [productId]: next }));
      const ok = await runAction(() => api.post(`/api/orders/${orderId}/prepared`, { productId, prepared: next }, { queueIfOffline: true }), {
        quietOffline: true,
        error: "Pointage non enregistré",
      });
      if (!ok) setLocalPrepared((prev) => ({ ...prev, [productId]: !next }));
    },
    [prepared, orderId],
  );

  const processScan = (code: string): ScanResult => {
    const product = findProductByBarcode(products, code.trim());
    const item = product ? items.find((i) => i.productId === product.id) : undefined;
    if (!product || !item) {
      const title = product ? "Produit absent de la commande" : "Code inconnu";
      setFeedback({ ok: false, title, detail: product?.name.toUpperCase() ?? code });
      return { ok: false, message: `${title} : ${product?.name.toUpperCase() ?? code}` };
    }
    // Une seule unité, produit non pesé et en stock : pointage direct. Sinon on ouvre la ligne.
    if (item.originalQuantity === 1 && !product.isPricePerKg && product.stock > 0) {
      setFeedback({ ok: true, title: "Préparé", detail: product.name.toUpperCase() });
      void togglePrepared(product.id, true);
      return { ok: true, message: `Préparé : ${product.name.toUpperCase()}` };
    }
    const title = product.stock <= 0 ? "Rupture de stock : vérifiez la quantité" : "Saisissez la quantité";
    setFeedback({ ok: true, title, detail: product.name.toUpperCase() });
    setCameraOpen(false);
    setEditing(item);
    return { ok: true, message: `${title} : ${product.name.toUpperCase()}` };
  };

  const handleScan = (code: string) => {
    if (scanRef.current) scanRef.current.value = "";
    if (code.trim()) scanSignal(processScan(code).ok);
  };

  const groups = useMemo(() => {
    const map = new Map<string, OrderItem[]>();
    for (const item of items) {
      const product = productsById.get(item.productId);
      const name = locations.find((l) => l.id === product?.locationId)?.name ?? "Non classé";
      map.set(name, [...(map.get(name) ?? []), item]);
    }
    for (const list of map.values()) list.sort((a, b) => pickingOrder(productsById.get(a.productId), productsById.get(b.productId)));
    return [...map.entries()].sort(([a], [b]) => (a === "Non classé" ? 1 : b === "Non classé" ? -1 : a.localeCompare(b)));
  }, [items, productsById, locations]);

  const palletPlan = useMemo(
    () => (view === "pallet" ? planPallets(items, products, locations, settings.palletMaxWeightKg) : null),
    [view, items, products, locations, settings.palletMaxWeightKg],
  );

  const isDone = (item: OrderItem) => !!prepared[item.productId] || (productsById.get(item.productId)?.stock ?? 0) <= 0;
  const hideDone = hiddenKeys !== null;
  const isHidden = (item: OrderItem) => !!hiddenKeys?.has(itemKey(item));
  const toggleHide = (on: boolean) => setHiddenKeys(on ? new Set(items.filter(isDone).map(itemKey)) : null);
  /** Lignes cochées depuis l'activation du masquage : visibles tant qu'on ne relance pas le masquage. */
  const newlyDone = hiddenKeys ? items.filter((i) => isDone(i) && !hiddenKeys.has(itemKey(i))).length : 0;
  const doneCount = items.filter(isDone).length;
  const canDeliver = items.length > 0 && doneCount === items.length;
  const partialLines = items.filter((i) => !prepared[i.productId] || (i.deliveredQuantity ?? i.originalQuantity) < i.originalQuantity);

  const deliver = async (force: boolean) => {
    if (!order) return;
    setDelivering(true);
    const ok = await runAction(() => api.post(`/api/orders/${order.id}/deliver`, { force, items }), {
      error: "Livraison impossible",
    });
    setDelivering(false);
    if (ok) {
      await refresh.orders();
      router.push(backUrl);
    }
  };

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg font-semibold">Commande introuvable ou inaccessible.</p>
        <Button asChild><Link href={backUrl}>Retour aux commandes</Link></Button>
      </div>
    );
  }
  if (!order || dataLoading) return <FullPageLoader label="Chargement de la commande…" />;
  if (order.status === "Livré") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <CheckCircle2 className="h-12 w-12 text-emerald-600" />
        <p className="text-lg font-semibold">Cette commande a déjà été livrée.</p>
        <Button asChild><Link href={backUrl}>Retour aux commandes</Link></Button>
      </div>
    );
  }

  const editingProduct = editing ? productsById.get(editing.productId) : undefined;

  /** Ligne de préparation, commune aux vues « emplacement » et « palette ». */
  const renderItem = (item: OrderItem, pallet?: { quantity: number; lineQuantity: number; elsewhere: string[] }) => {
    const product = productsById.get(item.productId);
    if (!product || isHidden(item)) return null;
    const isPrepared = !!prepared[item.productId];
    const outOfStock = product.stock <= 0;
    const missingWeights =
      product.isPricePerKg &&
      (item.deliveredQuantity ?? item.originalQuantity) > 0 &&
      (!item.actualWeights || item.actualWeights.length !== (item.deliveredQuantity ?? item.originalQuantity) || item.actualWeights.some((w) => !w));
    const delivered = item.deliveredQuantity ?? item.originalQuantity;
    const lots = product.lots?.length ? lotViews(product).filter((l) => l.quantity > 0) : [];
    return (
      <div key={`${itemKey(item)}${pallet ? `-${pallet.quantity}` : ""}`}
        className={cn("flex items-center gap-3 rounded-md border p-2", isPrepared ? "border-emerald-300 bg-emerald-50" : outOfStock ? "border-red-200 bg-red-50" : "bg-background")}>
        <button type="button" className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setDetailProduct(product)} aria-label={`Fiche de ${product.name}`}>
          <Image src={product.image} alt="" width={48} height={48} className="h-12 w-12 rounded-md object-cover" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">{product.name.toUpperCase()}</p>
          <p className="text-sm text-muted-foreground">
            {pallet && pallet.quantity !== pallet.lineQuantity ? (
              <>
                Sur cette palette <span className="text-base font-bold text-foreground">{pallet.quantity}</span> / {pallet.lineQuantity}
              </>
            ) : (
              <>
                Qté <span className="text-base font-bold text-foreground">{item.originalQuantity}</span>
              </>
            )}
            {product.isPack &&
              (item.orderAsUnits ? (
                <span className="ml-1 rounded bg-orange-100 px-1.5 py-0.5 text-xs font-bold uppercase text-orange-800">à l&apos;unité</span>
              ) : (
                <> pack(s) de {product.packQuantity}</>
              ))}
            {!pallet && delivered !== item.originalQuantity && <span className="ml-1 font-semibold text-orange-600">(livré : {delivered})</span>}
            {locationCode(product) !== "—" && <Badge variant="outline" className="ml-2 font-mono">{locationCode(product)}</Badge>}
            {product.fragile && pallet && <Badge variant="outline" className="ml-1 border-amber-400 text-amber-800">Fragile</Badge>}
            {outOfStock && <Badge variant="destructive" className="ml-1">Rupture</Badge>}
            {missingWeights && <Badge variant="outline" className="ml-1 border-orange-400 text-orange-700">Poids à saisir</Badge>}
          </p>
          {pallet && pallet.elsewhere.length > 0 && <p className="text-xs text-muted-foreground">Suite sur {pallet.elsewhere.join(", ")}</p>}
          {lots.length > 1 && (
            <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground" aria-label="Lots en stock">
              {lots.map((lot, index) => (
                <li key={lot.key} className={cn(index === 0 && "font-semibold text-foreground")}>
                  {index === 0 ? "À prendre d'abord : " : ""}
                  {lot.quantity} · {lotLabel(lot, locations)}
                </li>
              ))}
            </ul>
          )}
        </div>
        {deleteMode && userRole === "Patron" ? (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="icon" variant="destructive" className="h-11 w-11" aria-label="Retirer de la commande"><Trash2 className="h-5 w-5" /></Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader><AlertDialogTitle>Retirer {product.name.toUpperCase()} ?</AlertDialogTitle></AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction onClick={() => void saveItems(items.filter((i) => i !== item))}>Retirer</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : (
          <>
            <Button size="icon" variant="outline" className="h-11 w-11" onClick={() => setEditing(item)} aria-label="Modifier la ligne">
              <Pencil className="h-5 w-5" />
            </Button>
            <Button size="icon" variant={isPrepared ? "secondary" : "default"} className="h-11 w-11"
              onClick={() => void togglePrepared(item.productId)}
              disabled={!isPrepared && (outOfStock || !!missingWeights)}
              aria-label={isPrepared ? "Annuler le pointage" : "Marquer comme préparé"} aria-pressed={isPrepared}>
              <Check className="h-5 w-5" />
            </Button>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-muted/20">
      <header className="sticky top-0 z-10 space-y-2 border-b bg-background p-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" asChild aria-label="Retour">
            <Link href={backUrl}><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="line-clamp-2 font-bold leading-tight">{order.name?.toUpperCase() || `Commande n°${order.number}`}</h1>
            <p className="text-xs text-muted-foreground">{order.requester} · {doneCount}/{items.length} préparée{doneCount > 1 ? "s" : ""}</p>
          </div>
          {userRole === "Patron" && (
            <Button variant={deleteMode ? "destructive" : "outline"} size="icon" className="h-10 w-10 shrink-0" onClick={() => setDeleteMode(!deleteMode)} aria-label="Mode suppression" aria-pressed={deleteMode}>
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
          <Button variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => setAddOpen(true)} aria-label="Ajouter un produit">
            <PlusCircle className="h-5 w-5" />
          </Button>
        </div>
        <Progress value={items.length ? (doneCount / items.length) * 100 : 0} className="h-2" />
        <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <ScanLine className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={scanRef}
            placeholder="Douchette ou code + Entrée"
            className="h-12 pl-11 text-base"
            inputMode="numeric"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleScan(e.currentTarget.value);
              }
            }}
          />
        </div>
          <Button variant="outline" size="icon" className="h-12 w-12 shrink-0" onClick={() => setCameraOpen(true)} aria-label="Scanner avec la caméra">
            <Camera className="h-5 w-5" />
          </Button>
        </div>
        {feedback && (
          <div role="status" className={cn("flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium", feedback.ok ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900")}>
            {feedback.ok ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <XCircle className="h-5 w-5 shrink-0" />}
            <span>{feedback.title}</span>
            {feedback.detail && <span className="truncate font-normal">– {feedback.detail}</span>}
          </div>
        )}
      </header>

      <main className="flex-1 space-y-2 p-2 pb-28 sm:p-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-1 text-sm">
          <div className="inline-flex rounded-md border bg-background p-0.5" role="group" aria-label="Affichage">
            <Button type="button" size="sm" variant={view === "location" ? "default" : "ghost"} className="h-9" onClick={() => changeView("location")} aria-pressed={view === "location"}>
              <Warehouse className="mr-1.5 h-4 w-4" />Par emplacement
            </Button>
            <Button type="button" size="sm" variant={view === "pallet" ? "default" : "ghost"} className="h-9" onClick={() => changeView("pallet")} aria-pressed={view === "pallet"}>
              <Layers className="mr-1.5 h-4 w-4" />Par palette
            </Button>
          </div>
          <label className="flex items-center gap-2">
            <Switch checked={hideDone} onCheckedChange={toggleHide} />
            Masquer les lignes préparées
          </label>
          {!touch && (
            <label className="flex items-center gap-2" title="Replace le curseur dans le champ de scan après chaque action">
              <Switch checked={scanMode} onCheckedChange={setScanMode} />
              Curseur sur le scan
            </label>
          )}
        </div>
        {newlyDone > 0 && (
          <p className="flex flex-wrap items-center gap-2 px-1 text-sm text-muted-foreground" role="status">
            {newlyDone} ligne{newlyDone > 1 ? "s" : ""} cochée{newlyDone > 1 ? "s" : ""} depuis le masquage, encore affichée{newlyDone > 1 ? "s" : ""} pour vérification.
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => toggleHide(true)}>Les masquer aussi</Button>
          </p>
        )}
        {order.note && (
          <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><strong>Note :</strong> {order.note}</p>
        )}
        {view === "location" ? (
          <Accordion
            type="multiple"
            value={expanded}
            onValueChange={setExpanded}
            className="space-y-2"
          >
            {groups.map(([name, groupItems]) => {
              const done = groupItems.filter(isDone).length;
              if (groupItems.every(isHidden)) return null;
              return (
                <AccordionItem key={name} value={name} className="rounded-md border bg-card px-3">
                  <AccordionTrigger className="py-3 hover:no-underline">
                    <span className="flex items-center gap-3 font-semibold">
                      <Warehouse className="h-4 w-4" />
                      {name}
                      <Badge className={done === groupItems.length ? "bg-emerald-600" : "bg-muted-foreground"}>{done}/{groupItems.length}</Badge>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="space-y-2 pb-3">{groupItems.map((item) => renderItem(item))}</AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        ) : (
          palletPlan && (
            <div className="space-y-3">
              <p className="px-1 text-xs text-muted-foreground">
                Palettes de {settings.palletMaxWeightKg} kg au plus. Les produits de groupes d&apos;emplacements différents (frigo, mezzanine…) ne partagent pas
                une palette. Sur chaque palette, chargez dans l&apos;ordre : les plus lourds d&apos;abord, les fragiles en dernier.
              </p>
              {palletPlan.pallets.map((pallet) => {
                const done = pallet.lines.filter((l) => isDone(l.item)).length;
                if (pallet.lines.every((l) => isHidden(l.item))) return null;
                const fill = Math.round(pallet.volume * 100);
                const weightPct = Math.round((pallet.weight / (settings.palletMaxWeightKg * 1000)) * 100);
                return (
                  <section key={pallet.name} className="space-y-2 rounded-md border bg-card p-3" aria-label={pallet.name}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h2 className="flex items-center gap-2 font-semibold"><Layers className="h-4 w-4" />{pallet.name}</h2>
                      {pallet.groups.map((g) => <Badge key={g} variant="outline">{g}</Badge>)}
                      <Badge className={done === pallet.lines.length ? "bg-emerald-600" : "bg-muted-foreground"}>{done}/{pallet.lines.length}</Badge>
                      <span className={cn("ml-auto text-xs tabular-nums text-muted-foreground", weightPct > 100 && "font-semibold text-destructive")}>
                        {kg(pallet.weight)}{weightPct > 100 && " (surpoids : colis plus lourd qu'une palette)"} · {fill} % du volume
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
                      <div><Progress value={Math.min(100, fill)} className="h-1.5" aria-label="Volume de la palette" />Volume</div>
                      <div><Progress value={Math.min(100, weightPct)} className="h-1.5" aria-label="Poids de la palette" />Poids {weightPct} %</div>
                    </div>
                    {pallet.lines.map((line) =>
                      renderItem(line.item, {
                        quantity: line.quantity,
                        lineQuantity: line.lineQuantity,
                        elsewhere: palletPlan.pallets
                          .filter((other) => other !== pallet && other.lines.some((l) => l.item === line.item))
                          .map((other) => other.name),
                      }),
                    )}
                  </section>
                );
              })}
              {palletPlan.unplaced.length > 0 && (
                <section className="space-y-2 rounded-md border border-dashed border-amber-400 bg-amber-50/50 p-3" aria-label="Hors palette">
                  <h2 className="font-semibold">Hors palette ({palletPlan.unplaced.length})</h2>
                  <p className="text-xs text-muted-foreground">Il manque le poids ou la quantité par palette : complétez-les pour que ces produits soient placés automatiquement.</p>
                  {palletPlan.unplaced.map(({ item, product, missing }) => (
                    <div key={itemKey(item)} className="space-y-1">
                      {renderItem(item)}
                      {product && !isHidden(item) && (
                        <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => setPalletDataFor(product)}>
                          Compléter : {missing.join(" et ")}
                        </Button>
                      )}
                    </div>
                  ))}
                </section>
              )}
              {palletPlan.pallets.length === 0 && palletPlan.unplaced.length === 0 && (
                <p className="py-10 text-center text-muted-foreground">Aucune ligne à placer.</p>
              )}
            </div>
          )
        )}
      </main>

      <footer className="fixed inset-x-0 bottom-0 flex justify-end gap-2 border-t bg-background p-3">
        {userRole === "Patron" && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={delivering}><AlertTriangle className="mr-2 h-4 w-4" />Forcer la livraison</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Forcer la livraison ?</AlertDialogTitle>
                <AlertDialogDescription>Les lignes non pointées seront livrées à 0. L&apos;action est tracée dans l&apos;historique.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction onClick={() => void deliver(true)}>Forcer</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button size="lg" disabled={!canDeliver || delivering}>
              {delivering ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Truck className="mr-2 h-4 w-4" />}
              {canDeliver ? "Livrer" : `Reste ${items.length - doneCount} ligne${items.length - doneCount > 1 ? "s" : ""}`}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Confirmer la livraison ?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div>
                  {partialLines.length === 0 ? (
                    <p>Toutes les lignes sont complètes. Le stock sera décrémenté.</p>
                  ) : (
                    <>
                      <p className="mb-2">{partialLines.length} ligne(s) seront livrées partiellement :</p>
                      <ul className="max-h-48 list-disc overflow-y-auto pl-5 text-sm">
                        {partialLines.map((i) => (
                          <li key={`${i.productId}-${i.orderAsUnits}`}>
                            {i.productName} : {prepared[i.productId] ? i.deliveredQuantity ?? i.originalQuantity : 0} / {i.originalQuantity}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annuler</AlertDialogCancel>
              <AlertDialogAction onClick={() => void deliver(false)}>Livrer</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </footer>

      {editing && editingProduct && (
        <EditItemDialog
          item={editing}
          product={editingProduct}
          locations={locations}
          onClose={() => setEditing(null)}
          onReport={async () => {
            setEditing(null);
            const ok = await runAction(() => api.post(`/api/orders/${order.id}/report`, { productId: editing.productId, orderAsUnits: editing.orderAsUnits }), {
            });
            if (ok) void mutate();
          }}
          onSave={async (itemUpdates, productUpdates) => {
            const target = editing;
            setEditing(null);
            await saveItems(items.map((i) => (i === target ? { ...i, ...itemUpdates } : i)));
            if (Object.keys(productUpdates).length) {
              const ok = await runAction(() => api.patch(`/api/products/${target.productId}`, productUpdates, { queueIfOffline: true }), {
                quietOffline: true,
                error: "Mise à jour du produit impossible",
              });
              if (ok) void refresh.products();
            }
            if ((itemUpdates.deliveredQuantity ?? 0) > 0 && !prepared[target.productId]) void togglePrepared(target.productId, true);
          }}
        />
      )}

      <ProductDetailDialog
        product={detailProduct}
        locations={locations}
        suppliers={suppliers}
        onOpenChange={(open) => !open && setDetailProduct(null)}
        onEdit={(product) => {
          // « Modifier » depuis la fiche : on ouvre la ligne de la commande (quantité, DLC, emplacement).
          setDetailProduct(null);
          const line = items.find((i) => i.productId === product.id);
          if (line) setEditing(line);
        }}
      />

      {palletDataFor && (
        <PalletDataDialog
          product={palletDataFor}
          onClose={() => setPalletDataFor(null)}
          onSave={async (patch) => {
            const target = palletDataFor;
            setPalletDataFor(null);
            const ok = await runAction(() => api.patch(`/api/products/${target.id}`, patch), { error: "Enregistrement impossible" });
            if (ok) void refresh.products();
          }}
        />
      )}

      <CameraScanDialog open={cameraOpen} onOpenChange={setCameraOpen} onScan={processScan} />

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="flex max-h-[100dvh] max-w-xl flex-col">
          <DialogHeader>
            <DialogTitle>Ajouter des produits à la commande</DialogTitle>
            <DialogDescription>Scannez ou recherchez, saisissez la quantité puis ✓ (ou Entrée) pour passer au suivant.</DialogDescription>
          </DialogHeader>
          <ProductSearchDialog
            products={products.filter((p) => !p.isStandby)}
            items={items}
            onDone={() => setAddOpen(false)}
            onApply={(changes) => {
              let next = [...items];
              for (const { product, asUnits, quantity } of changes) {
                const index = next.findIndex((i) => i.productId === product.id && !!i.orderAsUnits === asUnits);
                if (quantity <= 0) {
                  if (index !== -1) next = next.filter((_, i) => i !== index);
                } else if (index !== -1) {
                  next[index] = { ...next[index], originalQuantity: quantity };
                } else {
                  next.push({ productId: product.id, productName: product.name.toUpperCase(), originalQuantity: quantity, orderAsUnits: asUnits });
                }
              }
              void saveItems(next);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
