"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import { fr } from "date-fns/locale";
import { Camera, CheckCircle2, ClipboardList, Pencil, PlusCircle, ShoppingCart, Trash2 } from "lucide-react";
import type { Category, Location, Order, Product, ProductInput, Rayon, Reception, ReceptionItem, ReceptionStatus, Supplier } from "@/lib/types";
import { findProductByBarcode } from "@/lib/barcode";
import { formatEuro } from "@/lib/pricing";
import { scanSignal } from "@/lib/scan";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import ProductDetailDialog from "../products/ProductDetailDialog";
import ProductForm from "../products/ProductForm";
import ReceptionItemDialog from "./ReceptionItemDialog";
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

type ReceptionFormProps = {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  products: Product[];
  suppliers: Supplier[];
  locations: Location[];
  categories: Category[];
  rayons: Rayon[];
  receptions: Reception[];
  orders: Order[];
  receptionToEdit?: Reception | null;
  initialStatus: ReceptionStatus;
  onSave: (items: ReceptionItem[], status: ReceptionStatus, receptionToUpdate?: Reception, name?: string, note?: string) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  onAddProduct: (product: ProductInput, newImage?: string, initialStock?: number) => Promise<Product | undefined>;
  onDemandProduct: (product: Product, quantity: number) => void;
  onAddToCart: (productId: string, quantity: number, orderAsUnits: boolean) => void;
  isValidationFlow?: boolean;
};

/** Ajout rapide au panier des commandes internes, depuis la réception (produit attendu par le magasin). */
function CartQuickAdd({ product, current, onClose, onConfirm }: { product: Product; current: { pack: number; unit: number }; onClose: () => void; onConfirm: (quantity: number, asUnits: boolean) => void }) {
  const [asUnits, setAsUnits] = useState(!product.isPack);
  const [quantity, setQuantity] = useState(asUnits ? current.unit : current.pack);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="leading-tight">Panier magasin</DialogTitle>
          <DialogDescription>{product.name.toUpperCase()}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PackToggle
            product={product}
            asUnits={asUnits}
            onChange={(v) => {
              setAsUnits(v);
              setQuantity(v ? current.unit : current.pack);
            }}
          />
          <QtyStepper value={quantity} onChange={setQuantity} label={product.name} />
        </div>
        <DialogFooter className="flex-row gap-2">
          <Button variant="outline" className="h-11 flex-1 sm:flex-none" onClick={onClose}>Annuler</Button>
          <Button className="h-11 flex-1 sm:flex-none" onClick={() => onConfirm(quantity, asUnits)}>Mettre au panier</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ReceptionForm({
  isOpen,
  setIsOpen,
  products,
  suppliers,
  locations,
  categories,
  rayons,
  receptions,
  orders,
  receptionToEdit,
  initialStatus,
  onSave,
  onUpdateProduct,
  onDeleteProduct,
  onAddProduct,
  isValidationFlow = false,
  onDemandProduct,
  onAddToCart,
}: ReceptionFormProps) {
  const { toast } = useToast();
  const [items, setItems] = useState<ReceptionItem[]>([]);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [initialKey, setInitialKey] = useState("");
  const [query, setQuery] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [panel, setPanel] = useState<"search" | "list">("search");
  const [priceItem, setPriceItem] = useState<string | null>(null);
  const [cartProduct, setCartProduct] = useState<Product | null>(null);
  const [zoomed, setZoomed] = useState<Product | null>(null);
  const [newProductOpen, setNewProductOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmValidate, setConfirmValidate] = useState(false);

  const isDemandMode = receptionToEdit ? receptionToEdit.status === "Demande" : initialStatus === "Demande";
  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const selectable = useMemo(() => products.filter((p) => !p.isStandby), [products]);
  const search = useProductSearch(selectable, query, products);

  useEffect(() => {
    if (!isOpen) return;
    const initial = receptionToEdit?.items ?? [];
    setItems(initial);
    setName(receptionToEdit?.name ?? "");
    setNote(receptionToEdit?.note ?? "");
    setInitialKey(JSON.stringify([initial, receptionToEdit?.name ?? "", receptionToEdit?.note ?? ""]));
    setQuery("");
    setSupplierId("");
    setPanel(receptionToEdit?.items.length ? "list" : "search");
  }, [isOpen, receptionToEdit]);

  const isDirty = JSON.stringify([items, name, note]) !== initialKey;

  const lastReception = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of receptions) {
      if (r.status !== "Validé") continue;
      for (const item of r.items) {
        const prev = map.get(item.productId);
        if (!prev || r.date > prev) map.set(item.productId, r.date);
      }
    }
    return map;
  }, [receptions]);

  const cartQuantities = useMemo(() => {
    const map = new Map<string, { pack: number; unit: number }>();
    for (const order of orders) {
      if (order.status !== "Panier" || order.name) continue;
      for (const item of order.items) {
        const entry = map.get(item.productId) ?? { pack: 0, unit: 0 };
        if (item.orderAsUnits) entry.unit += item.originalQuantity;
        else entry.pack += item.originalQuantity;
        map.set(item.productId, entry);
      }
    }
    return map;
  }, [orders]);

  const quantityOf = (productId: string) => items.find((i) => i.productId === productId)?.quantity ?? 0;

  const setQuantity = (product: Product, quantity: number) => {
    setItems((prev) => {
      const index = prev.findIndex((i) => i.productId === product.id);
      if (quantity <= 0) return index === -1 ? prev : prev.filter((_, i) => i !== index);
      if (index === -1) return [...prev, { productId: product.id, productName: product.name, quantity }];
      const next = [...prev];
      next[index] = { ...next[index], quantity };
      return next;
    });
  };

  const addByBarcode = (code: string): ScanResult => {
    const product = findProductByBarcode(products, code.trim());
    if (!product) return { ok: false, message: `Code inconnu : ${code}` };
    const quantity = quantityOf(product.id) + 1;
    setQuantity(product, quantity);
    return { ok: true, message: `+1 ${product.name.toUpperCase()} (${quantity})` };
  };

  const handleEnter = (value: string) => {
    const code = value.trim();
    if (/^\d{6,14}$/.test(code)) {
      const result = addByBarcode(code);
      scanSignal(result.ok);
      toast(result.ok ? { title: result.message } : { variant: "destructive", title: result.message, description: "Créez le produit avec « Nouveau produit »." });
      if (result.ok) setQuery("");
      return;
    }
    if (search.results.length === 1) {
      setQuantity(search.results[0], quantityOf(search.results[0].id) + 1);
      setQuery("");
    }
  };

  const supplierProducts = useMemo(
    () => (supplierId ? selectable.filter((p) => p.supplierId === supplierId).sort((a, b) => a.name.localeCompare(b.name)) : []),
    [supplierId, selectable],
  );
  const shown = search.active ? (supplierId ? search.results.filter((p) => p.supplierId === supplierId) : search.results) : supplierProducts;

  const lines = useMemo(
    () => items.filter((i) => i.quantity > 0).sort((a, b) => (productsById.get(a.productId)?.name ?? a.productName).localeCompare(productsById.get(b.productId)?.name ?? b.productName)),
    [items, productsById],
  );
  const priceChanges = lines.filter((i) => i.purchasePrice !== undefined || i.sellingPrice !== undefined).length;

  const submit = (status: ReceptionStatus) => {
    if (!lines.length) return;
    onSave(lines, status, receptionToEdit ?? undefined, name.trim(), note.trim());
    setIsOpen(false);
  };

  const handleSaveProduct = async (data: ProductInput, newImage?: string) => {
    if (newProductOpen) {
      const created = await onAddProduct(data, newImage, 0);
      if (!created) return;
      setNewProductOpen(false);
      setQuery("");
      setQuantity(created, 1);
      setPanel("list");
      toast({ title: "Produit créé et ajouté", description: created.name });
    } else if (productToEdit) {
      onUpdateProduct({ ...productToEdit, ...data } as Product, newImage);
      setProductToEdit(null);
    }
  };

  const renderResult = (product: Product) => {
    const quantity = quantityOf(product.id);
    const last = lastReception.get(product.id);
    const cart = cartQuantities.get(product.id);
    return (
      <div key={product.id} className={cn("flex items-center gap-2 border-b p-2 last:border-b-0", quantity > 0 && "bg-primary/5")}>
        <ProductThumb product={product} onZoom={setZoomed} />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-tight">{product.name.toUpperCase()}</p>
          <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            <StockHint stock={product.stock} />
            {last && <span>Reçu il y a {formatDistanceToNowStrict(new Date(last), { locale: fr })}</span>}
            {cart && (cart.pack > 0 || cart.unit > 0) && (
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                Panier : {[cart.pack && `${cart.pack} pack${cart.pack > 1 ? "s" : ""}`, cart.unit && `${cart.unit} u.`].filter(Boolean).join(" + ")}
              </span>
            )}
          </p>
        </div>
        {!isDemandMode && !product.isStandby && (
          <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-muted-foreground" onClick={() => setCartProduct(product)} aria-label="Mettre au panier magasin">
            <ShoppingCart className="h-4 w-4" />
          </Button>
        )}
        {quantity > 0 ? (
          <QtyStepper value={quantity} onChange={(q) => setQuantity(product, q)} label={product.name} />
        ) : (
          <Button type="button" className="h-10 shrink-0" onClick={() => setQuantity(product, 1)}>
            Ajouter
          </Button>
        )}
      </div>
    );
  };

  const searchPanel = (
    <section className={cn("flex min-h-0 flex-1 flex-col gap-2 md:flex", panel !== "search" && "hidden")} aria-label="Recherche de produits">
      <div className="flex gap-2">
        <SearchField value={query} onChange={setQuery} onEnter={handleEnter} placeholder="Nom, code-barres ou douchette…" />
        <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={() => setCameraOpen(true)} aria-label="Scanner avec la caméra">
          <Camera className="h-5 w-5" />
        </Button>
      </div>
      <div className="flex gap-2">
        <Select value={supplierId || "all"} onValueChange={(v) => setSupplierId(v === "all" ? "" : v)}>
          <SelectTrigger className="h-10 min-w-0 flex-1" aria-label="Fournisseur">
            <SelectValue placeholder="Fournisseur" />
          </SelectTrigger>
          <SelectContent className="max-h-[60dvh]">
            <SelectItem value="all">Tous les fournisseurs</SelectItem>
            {[...suppliers].sort((a, b) => a.name.localeCompare(b.name)).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" className="h-10 shrink-0" onClick={() => { setProductToEdit(null); setNewProductOpen(true); }}>
          <PlusCircle className="h-4 w-4 sm:mr-2" />
          <span className="sr-only sm:not-sr-only">Nouveau produit</span>
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-md border">
        {shown.length > 0 ? (
          <>
            <p className="sticky top-0 z-[1] border-b bg-background/95 px-3 py-1.5 text-xs text-muted-foreground backdrop-blur">
              {shown.length} produit{shown.length > 1 ? "s" : ""}
            </p>
            <LimitedList items={shown} render={renderResult} resetKey={`${query}|${supplierId}`} />
          </>
        ) : (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {search.active || supplierId ? "Aucun produit trouvé." : "Tapez au moins 2 lettres, scannez un code ou choisissez un fournisseur."}
          </p>
        )}
      </div>
    </section>
  );

  const listPanel = (
    <section className={cn("flex min-h-0 flex-1 flex-col gap-2 md:flex md:max-w-md", panel !== "list" && "hidden")} aria-label="Contenu du bon">
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Référence ou fournisseur (facultatif)" className="h-10 shrink-0" aria-label="Nom du bon" />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-md border">
        {lines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted-foreground">
            <ClipboardList className="h-8 w-8" />
            Aucun produit pour l&apos;instant.
          </div>
        ) : (
          lines.map((item) => {
            const product = productsById.get(item.productId);
            if (!product) return null;
            const purchase = item.purchasePrice ?? product.purchasePrice;
            const changed = item.purchasePrice !== undefined || item.sellingPrice !== undefined;
            return (
              <div key={item.productId} className="flex items-center gap-2 border-b p-2 last:border-b-0">
                <ProductThumb product={product} onZoom={setZoomed} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-semibold leading-tight">{product.name.toUpperCase()}</p>
                  {!isDemandMode && (
                    <button type="button" onClick={() => setPriceItem(item.productId)} className={cn("mt-0.5 text-left text-xs underline-offset-2 hover:underline", changed ? "font-semibold text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                      {purchase ? `${formatEuro(purchase)} HT` : "Prix d'achat ?"}
                      {changed && " · modifié"}
                    </button>
                  )}
                </div>
                <QtyStepper value={item.quantity} onChange={(q) => setQuantity(product, q)} label={product.name} />
                <div className="flex shrink-0 flex-col sm:flex-row">
                  {!isDemandMode && (
                    <Button type="button" variant="ghost" size="icon" className="h-9 w-9" onClick={() => setPriceItem(item.productId)} aria-label={`Prix de ${product.name}`}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive" onClick={() => setQuantity(product, 0)} aria-label={`Retirer ${product.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>
      <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (facultatif)" rows={2} className="shrink-0 resize-none" aria-label="Note" />
    </section>
  );

  const title = receptionToEdit
    ? isValidationFlow
      ? "Valider la réception"
      : isDemandMode
        ? "Modifier la demande"
        : "Modifier le bon de réception"
    : isDemandMode
      ? "Nouvelle demande"
      : "Nouveau bon de réception";
  const editedProduct = priceItem ? productsById.get(priceItem) : undefined;
  const editedItem = priceItem ? items.find((i) => i.productId === priceItem) : undefined;

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => (open ? setIsOpen(true) : isDirty ? setConfirmClose(true) : setIsOpen(false))}>
        <DialogContent className={WORK_DIALOG_CLASS} onPointerDownOutside={(e) => e.preventDefault()}>
          <DialogHeader className="shrink-0 pr-8 text-left">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="hidden sm:block">
              {isDemandMode ? "Listez les produits à demander au fournisseur." : "Ajoutez les produits reçus ; le crayon permet d'ajuster le prix d'achat."}
            </DialogDescription>
          </DialogHeader>

          <MobilePanelTabs
            value={panel}
            onChange={setPanel}
            tabs={[
              { id: "search", label: "Ajouter" },
              { id: "list", label: isDemandMode ? "Demande" : "Bon", count: lines.length },
            ]}
          />

          <div className="flex min-h-0 flex-1 gap-4">
            {searchPanel}
            {listPanel}
          </div>

          <DialogFooter className="shrink-0 flex-row gap-2 border-t pt-3 sm:items-center sm:space-x-0">
            <p className="mr-auto hidden text-sm text-muted-foreground sm:block">
              {lines.length} produit{lines.length > 1 ? "s" : ""}
              {priceChanges > 0 && ` · ${priceChanges} prix modifié${priceChanges > 1 ? "s" : ""}`}
            </p>
            {isDemandMode ? (
              <Button className="h-11 flex-1 sm:flex-none" onClick={() => submit("Demande")} disabled={!lines.length}>
                Enregistrer la demande
              </Button>
            ) : (
              <>
                <Button variant="outline" className="h-11 flex-1 sm:flex-none" onClick={() => submit("En attente")} disabled={!lines.length}>
                  Enregistrer
                </Button>
                <Button className="h-11 flex-1 sm:flex-none" onClick={() => setConfirmValidate(true)} disabled={!lines.length}>
                  <CheckCircle2 className="mr-2 h-4 w-4" />Valider
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmValidate} onOpenChange={setConfirmValidate}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Valider le bon de réception ?</AlertDialogTitle>
            <AlertDialogDescription>
              Le bon passe en préparation pour le pointage à l&apos;entrepôt.
              {priceChanges > 0
                ? ` Les prix de ${priceChanges} produit${priceChanges > 1 ? "s" : ""} seront mis à jour et les étiquettes proposées.`
                : " Aucun prix ne sera modifié."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Revenir</AlertDialogCancel>
            <AlertDialogAction onClick={() => submit("Préparation")}>Valider</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Abandonner les modifications ?</AlertDialogTitle>
            <AlertDialogDescription>Utilisez « Enregistrer » pour reprendre ce bon plus tard.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuer la saisie</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirmClose(false); setIsOpen(false); }}>Abandonner</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CameraScanDialog open={cameraOpen} onOpenChange={setCameraOpen} onScan={addByBarcode} />

      {editedProduct && editedItem && (
        <ReceptionItemDialog
          key={editedProduct.id}
          product={editedProduct}
          item={editedItem}
          onClose={() => setPriceItem(null)}
          onSave={(updated, barcode) => {
            setItems((prev) => prev.map((i) => (i.productId === updated.productId ? updated : i)));
            if (barcode !== undefined) onUpdateProduct({ ...editedProduct, barcode1: barcode });
            setPriceItem(null);
          }}
        />
      )}

      {cartProduct && (
        <CartQuickAdd
          product={cartProduct}
          current={cartQuantities.get(cartProduct.id) ?? { pack: 0, unit: 0 }}
          onClose={() => setCartProduct(null)}
          onConfirm={(quantity, asUnits) => {
            onAddToCart(cartProduct.id, quantity, asUnits);
            setCartProduct(null);
          }}
        />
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
        barcode={newProductOpen && /^\d{6,14}$/.test(query.trim()) ? query.trim() : undefined}
        onSave={handleSaveProduct}
        onDelete={(id) => {
          onDeleteProduct(id);
          setProductToEdit(null);
        }}
        categories={categories}
        locations={locations}
        suppliers={suppliers}
        rayons={rayons}
        allProducts={products}
      />
    </>
  );
}
