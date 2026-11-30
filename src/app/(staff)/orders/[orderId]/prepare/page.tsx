"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import useSWR from "swr";
import { parseISO } from "date-fns";
import { AlertTriangle, ArrowLeft, Camera, Check, CheckCircle2, Loader2, Pencil, PlusCircle, ScanLine, Search, Trash2, Truck, Undo2, Warehouse, XCircle } from "lucide-react";
import type { Location, Order, OrderItem, Product } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { useData } from "@/contexts/DataContext";
import { api, fetcher } from "@/lib/api";
import { runAction } from "@/lib/action";
import { findProductByBarcode } from "@/lib/barcode";
import { isTouchDevice, scanSignal } from "@/lib/scan";
import { CameraScanDialog, PackToggle, type ScanResult } from "@/components/shared/picking";
import { cn, normalizeString } from "@/lib/utils";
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

type ScanFeedback = { ok: boolean; title: string; detail?: string } | null;

const locationCode = (p: Product) =>
  p.aisle || p.rack || p.height ? `${p.aisle ?? ""}${p.rack ?? ""}${p.height ? String(p.height).padStart(2, "0") : ""}` : "—";

/** Ordre de parcours dans l'entrepôt : allée, rack, hauteur, puis nom. */
const pickingOrder = (a?: Product, b?: Product) =>
  (a?.aisle ?? "~").localeCompare(b?.aisle ?? "~") ||
  (a?.rack ?? 999) - (b?.rack ?? 999) ||
  (a?.height ?? 999) - (b?.height ?? 999) ||
  (a?.name ?? "").localeCompare(b?.name ?? "");

function ProductSearchDialog({ products, onSelect }: { products: Product[]; onSelect: (product: Product, quantity: number, asUnits: boolean) => void }) {
  const [asUnits, setAsUnits] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState("1");
  const results = useMemo(() => {
    const term = normalizeString(search.trim());
    if (term.length < 2) return [];
    const byCode = findProductByBarcode(products, search);
    if (byCode) return [byCode];
    return products.filter((p) => normalizeString(p.name).includes(term)).slice(0, 50);
  }, [products, search]);

  if (selected) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-4 rounded-md border bg-muted/50 p-3">
          <Image src={selected.image} alt="" width={56} height={56} className="rounded" />
          <p className="text-lg font-semibold">{selected.name.toUpperCase()}</p>
        </div>
        <div className="flex justify-end">
          <PackToggle product={selected} asUnits={asUnits} onChange={setAsUnits} />
        </div>
        <Label htmlFor="add-qty">Quantité</Label>
        <Input id="add-qty" type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} autoFocus
          onKeyDown={(e) => e.key === "Enter" && Number(quantity) > 0 && onSelect(selected, Number(quantity), asUnits || !selected.isPack)} />
        <DialogFooter>
          <Button variant="ghost" onClick={() => setSelected(null)}>Changer de produit</Button>
          <Button onClick={() => onSelect(selected, Number(quantity), asUnits || !selected.isPack)} disabled={!(Number(quantity) > 0)}>Ajouter</Button>
        </DialogFooter>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Nom ou code-barres…" className="pl-10" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
      </div>
      <ScrollArea className="h-72">
        <div className="space-y-1">
          {results.map((p) => (
            <button key={p.id} type="button" onClick={() => { setSelected(p); setAsUnits(false); }} className="flex w-full items-center gap-3 rounded-md border p-2 text-left hover:bg-muted">
              <Image src={p.image} alt="" width={40} height={40} className="rounded" />
              <span className="flex-1 font-medium">{p.name.toUpperCase()}</span>
              <Badge variant={p.stock > 0 ? "outline" : "destructive"}>Stock {p.stock}</Badge>
            </button>
          ))}
          {search.trim().length >= 2 && results.length === 0 && <p className="pt-8 text-center text-muted-foreground">Aucun produit trouvé.</p>}
        </div>
      </ScrollArea>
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
          <Button variant="outline" onClick={onReport}><Undo2 className="mr-2 h-4 w-4" />Reporter</Button>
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
  const { products, locations, refresh, isLoading: dataLoading } = useData();
  // Zones repliées par l'utilisateur (toutes ouvertes par défaut, même si les produits arrivent après la commande).
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const backUrl = "/?tab=orders&orderStatus=Valid%C3%A9";

  // Rafraîchi toutes les 5 s : plusieurs préparateurs peuvent travailler sur la même commande.
  const { data: order, error, mutate } = useSWR<Order>(`/api/orders/${orderId}`, fetcher, { refreshInterval: 5000 });
  const [localPrepared, setLocalPrepared] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<OrderItem | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [deleteMode, setDeleteMode] = useState(false);
  const [scanMode, setScanMode] = useState(true);
  const [feedback, setFeedback] = useState<ScanFeedback>(null);
  const [delivering, setDelivering] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const [hideDone, setHideDone] = useState(false);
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

  const isDone = (item: OrderItem) => !!prepared[item.productId] || (productsById.get(item.productId)?.stock ?? 0) <= 0;
  const doneCount = items.filter(isDone).length;
  const canDeliver = items.length > 0 && doneCount === items.length;
  const partialLines = items.filter((i) => !prepared[i.productId] || (i.deliveredQuantity ?? i.originalQuantity) < i.originalQuantity);

  const deliver = async (force: boolean) => {
    if (!order) return;
    setDelivering(true);
    const ok = await runAction(() => api.post(`/api/orders/${order.id}/deliver`, { force, items }), {
      success: "Commande livrée : stock mis à jour.",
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
          <label className="flex items-center gap-2">
            <Switch checked={hideDone} onCheckedChange={setHideDone} />
            Masquer les lignes préparées
          </label>
          {!touch && (
            <label className="flex items-center gap-2" title="Replace le curseur dans le champ de scan après chaque action">
              <Switch checked={scanMode} onCheckedChange={setScanMode} />
              Curseur sur le scan
            </label>
          )}
        </div>
        {order.note && (
          <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><strong>Note :</strong> {order.note}</p>
        )}
        <Accordion
          type="multiple"
          value={groups.map(([name]) => name).filter((name) => !collapsed.includes(name))}
          onValueChange={(open) => setCollapsed(groups.map(([name]) => name).filter((name) => !open.includes(name)))}
          className="space-y-2"
        >
          {groups.map(([name, groupItems]) => {
            const done = groupItems.filter(isDone).length;
            if (hideDone && done === groupItems.length) return null;
            return (
              <AccordionItem key={name} value={name} className="rounded-md border bg-card px-3">
                <AccordionTrigger className="py-3 hover:no-underline">
                  <span className="flex items-center gap-3 font-semibold">
                    <Warehouse className="h-4 w-4" />
                    {name}
                    <Badge className={done === groupItems.length ? "bg-emerald-600" : "bg-muted-foreground"}>{done}/{groupItems.length}</Badge>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="space-y-2 pb-3">
                  {groupItems.map((item) => {
                    const product = productsById.get(item.productId);
                    if (!product || (hideDone && isDone(item))) return null;
                    const isPrepared = !!prepared[item.productId];
                    const outOfStock = product.stock <= 0;
                    const missingWeights =
                      product.isPricePerKg &&
                      (item.deliveredQuantity ?? item.originalQuantity) > 0 &&
                      (!item.actualWeights || item.actualWeights.length !== (item.deliveredQuantity ?? item.originalQuantity) || item.actualWeights.some((w) => !w));
                    const delivered = item.deliveredQuantity ?? item.originalQuantity;
                    return (
                      <div key={`${item.productId}-${item.orderAsUnits}`}
                        className={cn("flex items-center gap-3 rounded-md border p-2", isPrepared ? "border-emerald-300 bg-emerald-50" : outOfStock ? "border-red-200 bg-red-50" : "bg-background")}>
                        <Image src={product.image} alt="" width={48} height={48} className="rounded-md object-cover" />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold leading-tight">{product.name.toUpperCase()}</p>
                          <p className="text-sm text-muted-foreground">
                            Qté <span className="text-base font-bold text-foreground">{item.originalQuantity}</span>
                            {product.isPack &&
                              (item.orderAsUnits ? (
                                <span className="ml-1 rounded bg-orange-100 px-1.5 py-0.5 text-xs font-bold uppercase text-orange-800">à l&apos;unité</span>
                              ) : (
                                <> pack(s) de {product.packQuantity}</>
                              ))}
                            {delivered !== item.originalQuantity && <span className="ml-1 font-semibold text-orange-600">(livré : {delivered})</span>}
                            {locationCode(product) !== "—" && <Badge variant="outline" className="ml-2 font-mono">{locationCode(product)}</Badge>}
                            {outOfStock && <Badge variant="destructive" className="ml-1">Rupture</Badge>}
                            {missingWeights && <Badge variant="outline" className="ml-1 border-orange-400 text-orange-700">Poids à saisir</Badge>}
                          </p>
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
                  })}
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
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
              success: `${editing.productName} reporté vers le panier.`,
            });
            if (ok) void mutate();
          }}
          onSave={async (itemUpdates, productUpdates) => {
            const target = editing;
            setEditing(null);
            await saveItems(items.map((i) => (i === target ? { ...i, ...itemUpdates } : i)));
            if (Object.keys(productUpdates).length) {
              const ok = await runAction(() => api.patch(`/api/products/${target.productId}`, productUpdates, { queueIfOffline: true }), {
                error: "Mise à jour du produit impossible",
              });
              if (ok) void refresh.products();
            }
            if ((itemUpdates.deliveredQuantity ?? 0) > 0 && !prepared[target.productId]) void togglePrepared(target.productId, true);
          }}
        />
      )}

      <CameraScanDialog open={cameraOpen} onOpenChange={setCameraOpen} onScan={processScan} />

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle>Ajouter un produit à la commande</DialogTitle></DialogHeader>
          <ProductSearchDialog
            products={products.filter((p) => !p.isStandby)}
            onSelect={(product, quantity, asUnits) => {
              setAddOpen(false);
              const existing = items.find((i) => i.productId === product.id && !!i.orderAsUnits === asUnits);
              const next = existing
                ? items.map((i) => (i === existing ? { ...i, originalQuantity: quantity } : i))
                : [...items, { productId: product.id, productName: product.name.toUpperCase(), originalQuantity: quantity, orderAsUnits: asUnits }];
              void saveItems(next);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
