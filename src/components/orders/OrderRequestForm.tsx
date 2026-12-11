"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, FolderTree, Link as LinkIcon, PlusCircle, Send, ShoppingBasket, Trash2, X } from "lucide-react";
import type { Category, Location, Order, OrderItem, OrderStatus, Product, ProductInput, Rayon, Supplier } from "@/lib/types";
import { findProductByBarcode } from "@/lib/barcode";
import { scanSignal } from "@/lib/scan";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import ProductDetailDialog from "../products/ProductDetailDialog";
import ProductForm from "../products/ProductForm";
import {
  CameraScanDialog,
  LimitedList,
  MobilePanelTabs,
  PackToggle,
  ProductThumb,
  QtyStepper,
  SearchField,
  StockHint,
  WORK_DIALOG_CLASS,
  useProductSearch,
  type ScanResult,
} from "../shared/picking";

type OrderRequestFormProps = {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  products: Product[];
  categories: Category[];
  rayons: Rayon[];
  locations: Location[];
  suppliers: Supplier[];
  orderToEdit?: Order | null;
  /** Renvoie vrai si la commande est enregistrée (ou mise en file d'attente hors ligne). */
  onSave: (items: Partial<OrderItem>[], status: OrderStatus, orderToUpdate?: Order, name?: string) => Promise<boolean>;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  onAddProduct: (product: ProductInput, newImage?: string, initialStock?: number) => Promise<Product | undefined>;
  onDemandProduct: (product: Product, quantity: number) => void;
};

type Line = Omit<OrderItem, "productName" | "deliveredQuantity">;
const lineKey = (productId: string, asUnits: boolean) => `${productId}-${asUnits}`;

function AssignBarcodeDialog({
  open,
  onOpenChange,
  products,
  barcode,
  onAssign,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  barcode: string;
  onAssign: (product: Product) => void;
}) {
  const [search, setSearch] = useState("");
  const { results } = useProductSearch(products, search);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[80dvh] max-w-xl flex-col">
        <DialogHeader>
          <DialogTitle>Associer le code-barres</DialogTitle>
          <DialogDescription>
            Le code <span className="rounded-sm bg-muted px-1 font-mono">{barcode}</span> sera ajouté au produit choisi.
          </DialogDescription>
        </DialogHeader>
        <SearchField value={search} onChange={setSearch} placeholder="Nom du produit…" autoFocus className="flex-none" />
        <div className="min-h-0 flex-1 overflow-y-auto rounded-md border">
          <LimitedList
            items={results}
            resetKey={search}
            className="divide-y"
            render={(product) => (
              <button key={product.id} type="button" onClick={() => onAssign(product)} className="flex w-full items-center gap-3 p-2 text-left hover:bg-muted">
                <ProductThumb product={product} size={36} />
                <span className="min-w-0 flex-1 truncate font-medium">{product.name}</span>
              </button>
            )}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Draft = { lines: Line[]; savedAt: number };

function readDraft(key: string): Draft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Draft;
    return Array.isArray(draft?.lines) ? draft : null;
  } catch {
    return null;
  }
}
function writeDraft(key: string, lines: Line[]) {
  try {
    localStorage.setItem(key, JSON.stringify({ lines, savedAt: Date.now() } satisfies Draft));
    return true;
  } catch {
    return false;
  }
}
function removeDraft(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* stockage indisponible */
  }
}

export default function OrderRequestForm({
  isOpen,
  setIsOpen,
  products: allProducts,
  categories,
  rayons,
  locations,
  suppliers,
  orderToEdit,
  onSave,
  onUpdateProduct,
  onDeleteProduct,
  onAddProduct,
  onDemandProduct,
}: OrderRequestFormProps) {
  const { toast } = useToast();
  const [lines, setLines] = useState<Line[]>([]);
  const [initialKey, setInitialKey] = useState("");
  const [query, setQuery] = useState("");
  const [browse, setBrowse] = useState("");
  const [panel, setPanel] = useState<"search" | "cart">("search");
  const [unitChoice, setUnitChoice] = useState<Record<string, boolean>>({});
  const [unmatched, setUnmatched] = useState<string | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [newProductOpen, setNewProductOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);
  const [zoomed, setZoomed] = useState<Product | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  /** ✓ ou Entrée sur une quantité : on vide la recherche et on y remet le curseur, prêt pour le scan suivant. */
  const backToSearch = () => {
    setQuery("");
    setUnmatched(null);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  const productsById = useMemo(() => new Map(allProducts.map((p) => [p.id, p])), [allProducts]);
  const selectable = useMemo(() => allProducts.filter((p) => !p.isStandby), [allProducts]);
  const search = useProductSearch(selectable, query, allProducts);

  useEffect(() => {
    if (!isOpen) return;
    const initial = (orderToEdit?.items ?? []).map(({ productName: _n, deliveredQuantity: _d, ...rest }) => rest);
    setLines(initial);
    setInitialKey(JSON.stringify(initial));
    setQuery("");
    setBrowse("");
    setPanel("search");
    setUnitChoice({});
    setUnmatched(null);
  }, [isOpen, orderToEdit]);

  const isDirty = JSON.stringify(lines) !== initialKey;

  // ---- Brouillon automatique : la commande en cours est gardée sur cet appareil (fermeture, panne, rechargement).
  const draftKey = `mds-order-draft:${orderToEdit?.id ?? "new"}`;
  const [pendingDraft, setPendingDraft] = useState<Draft | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSavedAt(null);
    const draft = readDraft(draftKey);
    const initial = JSON.stringify((orderToEdit?.items ?? []).map(({ productName: _n, deliveredQuantity: _d, ...rest }) => rest));
    setPendingDraft(draft && draft.lines.length > 0 && JSON.stringify(draft.lines) !== initial ? draft : null);
  }, [isOpen, draftKey, orderToEdit]);

  useEffect(() => {
    if (!isOpen) return;
    if (!isDirty) return;
    if (pendingDraft) setPendingDraft(null); // on continue une nouvelle saisie : l'ancien brouillon est remplacé
    const timer = setTimeout(() => {
      if (writeDraft(draftKey, lines)) setSavedAt(new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));
    }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, isOpen, isDirty, draftKey]);

  const resumeDraft = () => {
    if (!pendingDraft) return;
    setLines(pendingDraft.lines);
    setPendingDraft(null);
  };
  const discardDraft = () => {
    removeDraft(draftKey);
    setPendingDraft(null);
  };
  const lineCount = lines.length;
  const quantityOf = (productId: string, asUnits: boolean) => lines.find((l) => l.productId === productId && !!l.orderAsUnits === asUnits)?.originalQuantity ?? 0;

  const setQuantity = (productId: string, asUnits: boolean, quantity: number) => {
    setLines((prev) => {
      const index = prev.findIndex((l) => l.productId === productId && !!l.orderAsUnits === asUnits);
      if (quantity <= 0) return index === -1 ? prev : prev.filter((_, i) => i !== index);
      if (index === -1) return [...prev, { productId, originalQuantity: quantity, orderAsUnits: asUnits }];
      const next = [...prev];
      next[index] = { ...next[index], originalQuantity: quantity };
      return next;
    });
  };

  const addOne = (product: Product, asUnits: boolean) => {
    const quantity = quantityOf(product.id, asUnits) + 1;
    setQuantity(product.id, asUnits, quantity);
    return quantity;
  };

  const unmatchedCode = (code: string) => !findProductByBarcode(allProducts, code);

  // Produit scanné à mettre en avant : on place le focus sur son bouton « Ajouter » (ou sa quantité s'il est déjà au panier).
  const [focusProductId, setFocusProductId] = useState<string | null>(null);

  /** Code-barres lu : on affiche le produit sans l'ajouter, l'utilisateur choisit lui-même la quantité. */
  const showByBarcode = (raw: string): ScanResult => {
    const code = raw.trim();
    const product = findProductByBarcode(allProducts, code);
    if (!product) {
      setQuery(code);
      setUnmatched(code);
      return { ok: false, message: `Code inconnu : ${code}` };
    }
    if (product.isStandby) return { ok: false, message: `En stand-by, non commandable : ${product.name.trim().toUpperCase()}` };
    // Pack par défaut, quel que soit le code scanné (unité ou carton) ; « Unité » reste au choix.
    if (product.isPack) setUnitChoice((prev) => ({ ...prev, [product.id]: false }));
    setUnmatched(null);
    setQuery(code);
    setFocusProductId(product.id);
    return { ok: true, message: product.name.toUpperCase() };
  };

  const handleEnter = (value: string) => {
    const code = value.trim();
    if (!code) return;
    // Une douchette tape le code puis Entrée : on ajoute directement.
    if (/^\d{6,14}$/.test(code)) {
      const result = showByBarcode(code);
      scanSignal(result.ok);
      if (!result.ok && !unmatchedCode(code)) {
        toast({ variant: "destructive", title: result.message });
        setQuery("");
      }
      return;
    }
    if (search.results.length === 1) {
      const product = search.results[0];
      addOne(product, unitChoice[product.id] ?? !product.isPack);
      setQuery("");
    }
  };

  const browseProducts = useMemo(() => {
    if (!browse) return [];
    const [kind, id] = browse.split(":");
    const list =
      kind === "cat" ? selectable.filter((p) => p.categoryId === id || p.subCategoryId === id) : selectable.filter((p) => p.rayonId === id);
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [browse, selectable]);

  const browseLabel = useMemo(() => {
    const [kind, id] = browse.split(":");
    return (kind === "cat" ? categories.find((c) => c.id === id)?.name : rayons.find((r) => r.id === id)?.name) ?? "";
  }, [browse, categories, rayons]);
  const shown = search.active ? (browse ? search.results.filter((p) => browseProducts.includes(p)) : search.results) : browseProducts;
  useEffect(() => {
    if (!focusProductId || !shown.some((p) => p.id === focusProductId)) return;
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-product-row="${focusProductId}"] [data-focus-target]`)?.focus();
      setFocusProductId(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusProductId, shown]);

  const unknownCode = search.active && shown.length === 0 && /^\d{6,14}$/.test(query.trim()) ? query.trim() : unmatched;

  const sortedLines = useMemo(
    () => [...lines].sort((a, b) => (productsById.get(a.productId)?.name ?? "").localeCompare(productsById.get(b.productId)?.name ?? "")),
    [lines, productsById],
  );

  const [sending, setSending] = useState(false);
  const submit = async (status: OrderStatus) => {
    const items = lines
      .filter((l) => l.originalQuantity > 0)
      .map((l) => ({ ...l, productName: productsById.get(l.productId)?.name ?? "Produit inconnu" }));
    if (!items.length || sending) return;
    // Le brouillon est enregistré avant l'envoi : rien n'est perdu si l'appareil ou le réseau lâche.
    writeDraft(draftKey, lines);
    setSending(true);
    const ok = await onSave(items, status, orderToEdit ?? undefined);
    setSending(false);
    if (!ok) {
      toast({ variant: "destructive", title: "Commande non envoyée", description: "Le brouillon est conservé sur cet appareil : réessayez quand vous voulez." });
      return;
    }
    removeDraft(draftKey);
    setIsOpen(false);
  };

  const requestClose = () => (isDirty ? setConfirmClose(true) : setIsOpen(false));

  const handleSaveProduct = async (data: ProductInput, newImage?: string) => {
    if (newProductOpen) {
      const created = await onAddProduct(data, newImage, 0);
      if (!created) return;
      setNewProductOpen(false);
      setUnmatched(null);
      setQuery("");
      setQuantity(created.id, !created.isPack, 1);
    } else if (productToEdit) {
      onUpdateProduct({ ...productToEdit, ...data } as Product, newImage);
      setProductToEdit(null);
    }
  };

  const handleAssign = (product: Product) => {
    if (!unknownCode) return;
    const slot = (["barcode2", "cartonBarcode1", "cartonBarcode2"] as const).find((k) => !product[k]);
    if (!slot) {
      toast({ variant: "destructive", title: "Aucun emplacement libre", description: `${product.name} a déjà tous ses codes-barres.` });
      return;
    }
    onUpdateProduct({ ...product, [slot]: unknownCode });
    setAssignOpen(false);
    setUnmatched(null);
    setQuery("");
    const asUnits = slot === "barcode2" || !product.isPack;
    setQuantity(product.id, asUnits, quantityOf(product.id, asUnits) + 1);
  };

  const renderResult = (product: Product) => {
    const asUnits = unitChoice[product.id] ?? !product.isPack;
    const quantity = quantityOf(product.id, asUnits);
    return (
      <div key={product.id} data-product-row={product.id} className={cn("flex items-center gap-2 border-b p-2 last:border-b-0", quantity > 0 && "bg-primary/5")}>
        <ProductThumb product={product} onZoom={setZoomed} />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-tight">{product.name.toUpperCase()}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <StockHint stock={product.stock} />
            <PackToggle product={product} asUnits={asUnits} onChange={(v) => setUnitChoice((prev) => ({ ...prev, [product.id]: v }))} />
          </div>
        </div>
        {product.isStandby && quantity === 0 ? (
          <span className="shrink-0 rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">Stand-by</span>
        ) : quantity > 0 ? (
          <QtyStepper
            value={quantity}
            onChange={(q) => setQuantity(product.id, asUnits, q)}
            label={product.name}
            onConfirm={backToSearch}
          />
        ) : (
          <Button
            type="button"
            data-focus-target
            className="h-10 shrink-0"
            onClick={() => {
              setQuantity(product.id, asUnits, 1);
            }}
          >
            Ajouter
          </Button>
        )}
      </div>
    );
  };

  const searchPanel = (
    <section className={cn("flex min-h-0 flex-1 flex-col gap-2 md:flex", panel !== "search" && "hidden")} aria-label="Recherche de produits">
      {pendingDraft && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          <span className="min-w-0 flex-1">
            Commande non terminée retrouvée : {pendingDraft.lines.length} produit{pendingDraft.lines.length > 1 ? "s" : ""}, enregistrée à{" "}
            {new Date(pendingDraft.savedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.
          </span>
          <Button type="button" size="sm" className="h-9" onClick={resumeDraft}>Reprendre</Button>
          <Button type="button" size="sm" variant="ghost" className="h-9" onClick={discardDraft}>Ignorer</Button>
        </div>
      )}
      <div className="flex gap-2">
        <SearchField value={query} onChange={(v) => { setQuery(v); setUnmatched(null); }} onEnter={handleEnter} inputRef={searchRef} placeholder="Nom, code-barres ou douchette…" />
        <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={() => setCameraOpen(true)} aria-label="Scanner avec la caméra">
          <Camera className="h-5 w-5" />
        </Button>
        <Select value={browse || "none"} onValueChange={(v) => setBrowse(v === "none" ? "" : v)}>
          <SelectTrigger
            className={cn("h-11 w-11 shrink-0 justify-center p-0 [&>svg:last-child]:hidden", browse && "border-primary bg-primary/10 text-primary")}
            aria-label="Parcourir par catégorie ou rayon"
            title="Parcourir par catégorie ou rayon"
          >
            <FolderTree className="h-5 w-5" />
          </SelectTrigger>
          <SelectContent className="max-h-[60dvh]" align="end">
            <SelectItem value="none">Tous les produits</SelectItem>
            <SelectGroup>
              <SelectLabel>Catégories</SelectLabel>
              {categories
                .filter((c) => !c.parentId)
                .sort((a, b) => a.name.localeCompare(b.name))
                .flatMap((c) => [
                  <SelectItem key={c.id} value={`cat:${c.id}`}>{c.name}</SelectItem>,
                  ...categories
                    .filter((s) => s.parentId === c.id)
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((s) => <SelectItem key={s.id} value={`cat:${s.id}`} className="pl-12 text-muted-foreground">{s.name}</SelectItem>),
                ])}
            </SelectGroup>
            {rayons.length > 0 && (
              <SelectGroup>
                <SelectLabel>Rayons</SelectLabel>
                {[...rayons].sort((a, b) => a.name.localeCompare(b.name)).map((r) => <SelectItem key={r.id} value={`ray:${r.id}`}>{r.name}</SelectItem>)}
              </SelectGroup>
            )}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={() => { setProductToEdit(null); setNewProductOpen(true); }} aria-label="Nouveau produit" title="Nouveau produit">
          <PlusCircle className="h-5 w-5" />
        </Button>
      </div>
      {browse && (
        <div className="flex items-center gap-2 text-sm">
          <span className="truncate rounded-full bg-primary/10 px-3 py-1 font-medium text-primary">{browseLabel}</span>
          <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => setBrowse("")}>
            <X className="mr-1 h-4 w-4" />Tous les produits
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-md border">
        {shown.length > 0 ? (
          <>
            <p className="sticky top-0 z-[1] border-b bg-background/95 px-3 py-1.5 text-xs text-muted-foreground backdrop-blur">
              {shown.length} produit{shown.length > 1 ? "s" : ""}
            </p>
            <LimitedList items={shown} render={renderResult} resetKey={`${query}|${browse}`} />
          </>
        ) : unknownCode ? (
          <div className="space-y-3 p-6 text-center">
            <p className="text-sm text-muted-foreground">
              Code-barres inconnu : <span className="font-mono text-foreground">{unknownCode}</span>
            </p>
            <div className="flex flex-col justify-center gap-2 sm:flex-row">
              <Button onClick={() => { setProductToEdit(null); setNewProductOpen(true); }}>
                <PlusCircle className="mr-2 h-4 w-4" />Créer le produit
              </Button>
              <Button variant="outline" onClick={() => setAssignOpen(true)}>
                <LinkIcon className="mr-2 h-4 w-4" />Associer à un produit
              </Button>
            </div>
          </div>
        ) : (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {search.active || browse ? "Aucun produit trouvé." : "Tapez au moins 2 lettres, scannez un code ou choisissez une catégorie."}
          </p>
        )}
      </div>
    </section>
  );

  const cartPanel = (
    <section className={cn("flex min-h-0 flex-1 flex-col gap-2 md:flex md:max-w-md", panel !== "cart" && "hidden")} aria-label="Contenu de la commande">
      <div className="hidden items-center justify-between md:flex">
        <h3 className="font-semibold">Commande</h3>
        <span className="text-sm text-muted-foreground">{lineCount} ligne{lineCount > 1 ? "s" : ""}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-md border">
        {sortedLines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted-foreground">
            <ShoppingBasket className="h-8 w-8" />
            Aucun produit pour l&apos;instant.
          </div>
        ) : (
          sortedLines.map((line) => {
            const product = productsById.get(line.productId);
            if (!product) return null;
            const asUnits = !!line.orderAsUnits;
            return (
              <div key={lineKey(line.productId, asUnits)} className="flex items-center gap-2 border-b p-2 last:border-b-0">
                <ProductThumb product={product} onZoom={setZoomed} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-semibold leading-tight">{product.name.toUpperCase()}</p>
                  <p className="mt-0.5 text-xs">
                    {product.isStandby && <span className="mr-2 font-semibold text-amber-700">Stand-by</span>}
                    {product.isPack && <span className="mr-2 font-medium">{asUnits ? "Unité" : `Pack ×${product.packQuantity ?? "?"}`}</span>}
                    <StockHint stock={product.stock} />
                  </p>
                </div>
                <QtyStepper value={line.originalQuantity} onChange={(q) => setQuantity(line.productId, asUnits, q)} label={product.name} />
                <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => setQuantity(line.productId, asUnits, 0)} aria-label={`Retirer ${product.name}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })
        )}
      </div>
    </section>
  );

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => (open ? setIsOpen(true) : requestClose())}>
        <DialogContent className={WORK_DIALOG_CLASS} onPointerDownOutside={(e) => e.preventDefault()}>
          <DialogHeader className="shrink-0 pr-8 text-left">
            <DialogTitle className="flex flex-wrap items-baseline gap-x-3">
              {orderToEdit ? "Modifier le bon de commande" : "Nouveau bon de commande"}
              {savedAt && isDirty && <span className="text-xs font-normal text-muted-foreground">Brouillon sauvegardé à {savedAt}</span>}
            </DialogTitle>
            <DialogDescription className="hidden sm:block">Recherchez, scannez ou parcourez les catégories ; les quantités s&apos;ajustent directement.</DialogDescription>
          </DialogHeader>

          <MobilePanelTabs
            value={panel}
            onChange={setPanel}
            tabs={[
              { id: "search", label: "Ajouter" },
              { id: "cart", label: "Commande", count: lineCount },
            ]}
          />

          <div className="flex min-h-0 flex-1 gap-4">
            {searchPanel}
            {cartPanel}
          </div>

          <DialogFooter className="shrink-0 flex-row gap-2 border-t pt-3 sm:items-center sm:space-x-0">
            <p className="mr-auto hidden text-sm text-muted-foreground sm:block">
              {lineCount} ligne{lineCount > 1 ? "s" : ""}
            </p>
            <Button type="button" variant="outline" className="h-11 flex-1 sm:flex-none" onClick={() => void submit("Panier")} disabled={!lineCount || sending}>
              Enregistrer
            </Button>
            <Button type="button" className="h-11 flex-1 sm:flex-none" onClick={() => void submit("En attente")} disabled={!lineCount || sending}>
              <Send className="mr-2 h-4 w-4" />Envoyer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Abandonner les modifications ?</AlertDialogTitle>
            <AlertDialogDescription>
              Les produits ajoutés ne seront pas enregistrés. Utilisez « Enregistrer » pour garder la commande dans les paniers.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuer la saisie</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirmClose(false); removeDraft(draftKey); setIsOpen(false); }}>Abandonner</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CameraScanDialog
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        onScan={(code) => {
          const result = showByBarcode(code);
          if (result.ok) setCameraOpen(false);
          return result;
        }}
      />

      {unknownCode && (
        <AssignBarcodeDialog open={assignOpen} onOpenChange={setAssignOpen} products={selectable} barcode={unknownCode} onAssign={handleAssign} />
      )}

      <ProductDetailDialog
        product={zoomed}
        locations={locations}
        suppliers={suppliers}
        onOpenChange={() => setZoomed(null)}
        onEdit={(product) => {
          setZoomed(null);
          setNewProductOpen(false);
          setProductToEdit(product);
        }}
        onDemand={onDemandProduct}
      />

      <ProductForm
        isOpen={newProductOpen || !!productToEdit}
        setIsOpen={(open) => {
          if (!open) {
            setProductToEdit(null);
            setNewProductOpen(false);
          }
        }}
        productToEdit={newProductOpen ? null : productToEdit}
        barcode={newProductOpen ? unknownCode ?? undefined : undefined}
        onSave={handleSaveProduct}
        onDelete={(id) => {
          onDeleteProduct(id);
          setProductToEdit(null);
        }}
        categories={categories}
        locations={locations}
        suppliers={suppliers}
        rayons={rayons}
        allProducts={allProducts}
      />
    </>
  );
}
