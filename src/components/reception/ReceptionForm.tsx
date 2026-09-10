

"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import dynamic from 'next/dynamic';
import type { Product, ReceptionItem, Supplier, ReceptionStatus, Reception, Location, Category, Rayon, Order } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Search, ZoomIn, Plus, Pencil, X, Trash2, ScanLine, Minus, Send, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "../ui/scroll-area";
import Image from "next/image";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { normalizeString } from "@/lib/utils";
import ProductDetailDialog from "../products/ProductDetailDialog";
import ProductForm from "../products/ProductForm";
import { useDebounce } from "@/hooks/use-debounce";
import ReceptionItemDialog from "./ReceptionItemDialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "../ui/badge";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

const BarcodeScanner = dynamic(() => import('../products/BarcodeScanner'), { ssr: false });

type ProductSelectorDialogProps = {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    products: Product[];
    suppliers: Supplier[];
    onValidate?: (items: ReceptionItem[]) => void;
    onAddNewProduct: () => void;
    onZoom: (product: Product) => void;
    items: ReceptionItem[];
    onScan: (product: Product) => void;
    isSingleSelectMode: boolean;
    receptions: Reception[];
    orders: Order[];
    onAddToCart: (productId: string, quantity: number, orderAsUnits: boolean) => void;
}

function ProductSelectorDialog({
    isOpen,
    onOpenChange,
    products,
    suppliers,
    onValidate,
    onAddNewProduct,
    onZoom,
    items: initialItems,
    onScan,
    isSingleSelectMode,
    receptions,
    orders,
    onAddToCart,
}: ProductSelectorDialogProps) {
    const [inputValue, setInputValue] = useState("");
    const debouncedSearchQuery = useDebounce(inputValue, 300);
    const [selectedSupplier, setSelectedSupplier] = useState<string | null>(null);
    const [isScannerOpen, setIsScannerOpen] = useState(false);
    const { toast } = useToast();
    const [quickAddState, setQuickAddState] = useState<{ productId: string; quantity: number | string; orderAsUnits: boolean; } | null>(null);


    const [localItems, setLocalItems] = useState<ReceptionItem[]>([]);
    useEffect(() => {
        if(isOpen && !isSingleSelectMode) {
            setLocalItems(initialItems);
        }
    }, [isOpen, initialItems, isSingleSelectMode]);
    
    const productLastReceptionDate = useMemo(() => {
        const dateMap = new Map<string, string>();
        const validatedReceptions = receptions.filter(r => r.status === 'Validé');

        validatedReceptions.forEach(reception => {
            reception.items.forEach(item => {
                const existingDate = dateMap.get(item.productId);
                if (!existingDate || new Date(reception.date) > new Date(existingDate)) {
                    dateMap.set(item.productId, reception.date);
                }
            });
        });
        return dateMap;
    }, [receptions]);
    
    const clientOrderQuantities = useMemo(() => {
        const map = new Map<string, { pack: number; unit: number }>();
        const cartOrders = orders.filter(o => o.status === 'Panier' && !o.name);

        cartOrders.forEach(order => {
            order.items.forEach(item => {
                const entry = map.get(item.productId) || { pack: 0, unit: 0 };
                if (item.orderAsUnits) {
                    entry.unit += item.originalQuantity;
                } else {
                    entry.pack += item.originalQuantity;
                }
                map.set(item.productId, entry);
            });
        });

        return map;
    }, [orders]);


    const handleQuantityChange = useCallback((product: Product, newQuantity: number | string) => {
        let quantity: number;
        if (typeof newQuantity === 'string') {
            if (newQuantity === '') {
                quantity = 0;
            } else {
                const parsed = parseInt(newQuantity, 10);
                if (isNaN(parsed)) return;
                quantity = parsed;
            }
        } else {
            quantity = newQuantity;
        }

        if (quantity < 0) quantity = 0;

        setLocalItems(prev => {
            const existingIndex = prev.findIndex(item => item.productId === product.id);
            
            if (existingIndex > -1) {
                const updatedItems = [...prev];
                if (quantity === 0) {
                    updatedItems.splice(existingIndex, 1);
                } else {
                    updatedItems[existingIndex] = { ...updatedItems[existingIndex], quantity: quantity };
                }
                return updatedItems;
            } else if (quantity > 0) {
                const newItem: ReceptionItem = {
                    productId: product.id,
                    productName: product.name,
                    quantity: quantity
                };
                return [...prev, newItem];
            }
            return prev;
        });
    }, []);

    const filteredProducts = useMemo(() => {
        const trimmedSearch = debouncedSearchQuery.trim();

        const productHasBarcode = (product: Product, barcode: string) => {
            const oldBarcode = (product as any).barcode;
            const oldBarcodes = (product as any).barcodes;
            return product.barcode1 === barcode ||
                   product.barcode2 === barcode ||
                   product.cartonBarcode1 === barcode ||
                   product.cartonBarcode2 === barcode ||
                   (oldBarcode && oldBarcode === barcode) ||
                   (Array.isArray(oldBarcodes) && oldBarcodes.includes(barcode));
        };

        if (trimmedSearch.length > 0) {
            const barcodeMatch = products.find(p => productHasBarcode(p, trimmedSearch));
            if (barcodeMatch) return [barcodeMatch];
        }

        let results = products.filter(p => !p.isStandby);
        if (selectedSupplier) {
            results = results.filter(p => p.supplierId === selectedSupplier);
        }
        
        if (trimmedSearch.length >= 3) {
            const normalizedSearch = normalizeString(trimmedSearch);
            results = results.filter(p => normalizeString(p.name).includes(normalizedSearch));
        } else if (!selectedSupplier) {
            return [];
        }
        return results;
    }, [debouncedSearchQuery, products, selectedSupplier]);
    
    const handleValidate = () => {
        if(onValidate) {
            onValidate(localItems);
        }
        onOpenChange(false);
    }
    
    const handleScanFromScanner = (barcode: string) => {
        setIsScannerOpen(false);
        const productHasBarcode = (product: Product, barcode: string) => {
            const oldBarcode = (product as any).barcode;
            const oldBarcodes = (product as any).barcodes;
            return product.barcode1 === barcode ||
                   product.barcode2 === barcode ||
                   product.cartonBarcode1 === barcode ||
                   product.cartonBarcode2 === barcode ||
                   (oldBarcode && oldBarcode === barcode) ||
                   (Array.isArray(oldBarcodes) && oldBarcodes.includes(barcode));
        };
        const product = products.find(p => productHasBarcode(p, barcode));
        if (product) {
            onScan(product);
        } else {
            toast({
                variant: "destructive",
                title: "Produit non trouvé",
                description: "Aucun produit ne correspond à ce code-barres.",
            });
        }
    };
    
    const handleOpenQuickAdd = (product: Product) => {
        const cartEntry = clientOrderQuantities.get(product.id);
        const defaultOrderAsUnits = !product.isPack;
        const existingQuantity = defaultOrderAsUnits ? cartEntry?.unit : cartEntry?.pack;
        setQuickAddState({ productId: product.id, quantity: existingQuantity ?? 0, orderAsUnits: defaultOrderAsUnits });
    };

    const handleQuickAddChange = (productId: string, newQuantity: number | string, orderAsUnits?: boolean) => {
        const product = products.find(p => p.id === productId);
        if (!product) return;

        let quantity: number | string = newQuantity;
        if (typeof newQuantity === 'string') {
            if (newQuantity === '') {
                quantity = '';
            } else {
                const parsed = parseInt(newQuantity, 10);
                quantity = isNaN(parsed) ? '' : parsed;
            }
        }
         if (typeof quantity === 'number' && quantity < 0) quantity = 0;
        
        setQuickAddState(prevState => {
            if (!prevState) return null;
            const isChangingUnits = orderAsUnits !== undefined && prevState.orderAsUnits !== orderAsUnits;
            const newState = {
                productId,
                quantity: quantity,
                orderAsUnits: orderAsUnits !== undefined ? orderAsUnits : prevState.orderAsUnits
            };

            if (isChangingUnits) {
                const cartEntry = clientOrderQuantities.get(product.id);
                const existingQuantity = newState.orderAsUnits ? cartEntry?.unit : cartEntry?.pack;
                 newState.quantity = existingQuantity ?? 0;
            }

            return newState;
        });
    };

    const handleQuickAddValidate = () => {
        if (quickAddState) {
            const { productId, quantity, orderAsUnits } = quickAddState;
            const finalQuantity = quantity === '' ? 0 : Number(quantity);
            onAddToCart(productId, finalQuantity, orderAsUnits);
            setQuickAddState(null);
            toast({ title: "Produit ajouté à la commande client." });
        }
    };


    const renderProductSearchItem = (product: Product) => {
        const item = localItems.find(i => i.productId === product.id);
        const quantity = item?.quantity ?? 0;
        const lastReceptionDate = productLastReceptionDate.get(product.id);
        const isQuickAdding = quickAddState?.productId === product.id;
        const cartEntry = clientOrderQuantities.get(product.id);
        const packQtyInCart = cartEntry?.pack ?? 0;
        const unitQtyInCart = cartEntry?.unit ?? 0;
        
        const mainContent = (
             <div className="flex-grow min-w-0">
                <p className="font-semibold text-xs truncate" title={product.name}>{product.name}</p>
                <div className="flex items-center gap-1 flex-wrap">
                    <Badge variant={product.stock === 0 ? "destructive" : "outline"} className="text-[9px] h-4">Stock: {product.stock}</Badge>
                    {lastReceptionDate && (
                      <Badge variant="outline" className="text-[9px] h-4">Dern. liv.: {formatDistanceToNow(new Date(lastReceptionDate), { locale: fr, addSuffix: true })}</Badge>
                    )}
                    {(packQtyInCart > 0 || unitQtyInCart > 0) && (
                      <div className="flex items-center gap-1 flex-wrap">
                        {packQtyInCart > 0 && (
                          <Badge variant="outline" className="text-[9px] h-4 border-emerald-300 text-emerald-700">
                            Packs cmd: {packQtyInCart}
                          </Badge>
                        )}
                        {unitQtyInCart > 0 && (
                          <Badge variant="outline" className="text-[9px] h-4 border-sky-300 text-sky-700">
                            Unités cmd: {unitQtyInCart}
                          </Badge>
                        )}
                      </div>
                    )}
                </div>
            </div>
        );

        if (isSingleSelectMode) {
             return (
                <div key={product.id} className="flex items-center gap-2 p-2 rounded-md hover:bg-muted cursor-pointer" onClick={() => onScan(product)}>
                    <div className="relative group cursor-pointer flex-shrink-0" onClick={(e) => { e.stopPropagation(); onZoom(product); }}>
                        <Image src={product.image} alt={product.name} width={32} height={32} className="rounded object-cover aspect-square" />
                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                            <ZoomIn className="h-5 w-5 text-white" />
                        </div>
                    </div>
                    {mainContent}
                    <Button size="sm" className="h-10 pointer-events-none" asChild={false}>Sélectionner</Button>
                </div>
            )
        }
        
        return (
            <div key={product.id} className="flex flex-col gap-1 p-1 rounded-md hover:bg-muted border-b last:border-b-0">
                <div className="flex items-center gap-2">
                    <div className="relative group cursor-pointer flex-shrink-0" onClick={() => onZoom(product)}>
                        <Image src={product.image} alt={product.name} width={32} height={32} className="rounded object-cover aspect-square" />
                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                            <ZoomIn className="h-5 w-5 text-white" />
                        </div>
                    </div>
                    {mainContent}
                    <div className="flex items-center gap-1">
                        <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handleOpenQuickAdd(product)}>
                            <Send className="h-4 w-4" />
                        </Button>
                        <div className="flex items-center gap-1">
                            {quantity > 0 ? (
                                <>
                                    <Button type="button" variant="outline" size="icon" className="h-10 w-10" onClick={() => handleQuantityChange(product, quantity - 1)}>
                                        <Minus className="h-4 w-4" />
                                    </Button>
                                    <Input
                                        type="number"
                                        value={quantity}
                                        onChange={(e) => handleQuantityChange(product, e.target.value)}
                                        className="w-20 h-10 text-center text-base"
                                        onClick={(e) => e.stopPropagation()}
                                    />
                                    <Button type="button" variant="outline" size="icon" className="h-10 w-10" onClick={() => handleQuantityChange(product, quantity + 1)}>
                                        <Plus className="h-4 w-4" />
                                    </Button>
                                </>
                            ) : (
                                <Button size="sm" className="h-10" onClick={() => handleQuantityChange(product, 1)}>Ajouter</Button>
                            )}
                        </div>
                    </div>
                </div>
                 {isQuickAdding && (
                    <div className="col-span-full flex items-center gap-1 pt-2 border-t mt-2">
                        {product.isPack && (
                            <Button 
                                variant="outline" 
                                className="h-8 text-xs px-2"
                                onClick={() => handleQuickAddChange(product.id, quickAddState.quantity, !quickAddState.orderAsUnits)}
                            >
                                {quickAddState.orderAsUnits ? 'Unité' : 'Pack'}
                            </Button>
                        )}
                        <div className="flex-grow flex items-center gap-1">
                            <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handleQuickAddChange(product.id, Math.max(0, Number(quickAddState.quantity) - 1))}>
                                <Minus className="h-4 w-4" />
                            </Button>
                             <Input 
                                type="number" 
                                value={quickAddState.quantity} 
                                onChange={(e) => handleQuickAddChange(product.id, e.target.value)}
                                className="h-8 text-center text-sm w-12 sm:w-20"
                                placeholder="0"
                            />
                            <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handleQuickAddChange(product.id, Number(quickAddState.quantity) + 1)}>
                                <Plus className="h-4 w-4" />
                            </Button>
                        </div>
                         <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setQuickAddState(null) }}>
                            <X className="h-4 w-4" />
                        </Button>
                        <Button variant="default" size="icon" className="h-8 w-8" onClick={handleQuickAddValidate}>
                            <Check className="h-4 w-4" />
                        </Button>
                    </div>
                )}
            </div>
        )
    };

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-2xl h-[80vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Ajouter des produits à la réception</DialogTitle>
                </DialogHeader>
                <div className="flex flex-col gap-4 flex-grow min-h-0">
                    <div className="grid sm:grid-cols-2 gap-2">
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                            <Input type="search" placeholder="Rechercher ou scanner..." className="pl-10 text-base" value={inputValue} onChange={(e) => setInputValue(e.target.value)} />
                             {inputValue && (
                                <Button variant="ghost" size="icon" className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7" onClick={() => setInputValue("")}>
                                    <X className="h-4 w-4" />
                                </Button>
                            )}
                        </div>
                         <div className="flex gap-2">
                             <Select onValueChange={(value) => setSelectedSupplier(value === 'all' ? null : value)}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Filtrer par fournisseur" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Tous les fournisseurs</SelectItem>
                                    {suppliers.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                                </SelectContent>
                            </Select>
                            <Button variant="outline" size="icon" onClick={() => setIsScannerOpen(true)}>
                                <ScanLine className="h-5 w-5"/>
                            </Button>
                         </div>
                    </div>
                     <div className="flex-shrink-0">
                        <Button variant="outline" onClick={onAddNewProduct}>
                            <Plus className="mr-2 h-4 w-4" /> Ajouter une nouveauté
                        </Button>
                    </div>
                    <ScrollArea className="flex-grow border rounded-md">
                        <div className="p-2 space-y-1">
                            {(debouncedSearchQuery.trim().length > 0 || selectedSupplier) ? (
                                filteredProducts.length > 0 ? (
                                    filteredProducts.map(renderProductSearchItem)
                                ) : (
                                    <p className="text-center text-muted-foreground p-4">Aucun produit trouvé.</p>
                                )
                            ) : (
                                <div className="flex items-center justify-center h-full text-muted-foreground">
                                    <p>Recherchez un produit ou filtrez pour commencer.</p>
                                </div>
                            )}
                        </div>
                    </ScrollArea>
                </div>
                 <DialogFooter>
                    {isSingleSelectMode ? (
                        <Button variant="outline" onClick={() => onOpenChange(false)}>Fermer</Button>
                    ) : (
                        <Button onClick={handleValidate}>Valider la sélection</Button>
                    )}
                 </DialogFooter>
                  <Dialog open={isScannerOpen} onOpenChange={setIsScannerOpen}>
                    <DialogContent>
                        <DialogHeader><DialogTitle>Scanner un code-barres</DialogTitle></DialogHeader>
                        <BarcodeScanner onScan={handleScanFromScanner} />
                    </DialogContent>
                </Dialog>
            </DialogContent>
        </Dialog>
    )
}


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
  onAddProduct: (product: Omit<Product, 'id' | 'image' | 'stock'>, newImage?: string, initialStock?: number) => Promise<Product | undefined>;
  onDemandProduct: (product: Product, quantity: number) => void;
  onAddToCart: (productId: string, quantity: number, orderAsUnits: boolean) => void;
  isValidationFlow?: boolean;
};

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
  const [items, setItems] = useState<ReceptionItem[]>([]);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [isProductSelectorOpen, setIsProductSelectorOpen] = useState(false);
  const [zoomedProduct, setZoomedProduct] = useState<Product | null>(null);
  const [productToEditInForm, setProductToEditInForm] = useState<Product | null>(null);
  const [editingItem, setEditingItem] = useState<Product | null>(null);
  const [isCancelAlertOpen, setIsCancelAlertOpen] = useState(false);
  const [isNewProductFlow, setIsNewProductFlow] = useState(false);

  const isDemandMode = (!receptionToEdit && initialStatus === 'Demande') || receptionToEdit?.status === 'Demande';

  const resetForm = useCallback(() => {
    setItems([]);
    setEditingItem(null);
    setIsNewProductFlow(false);
    setName("");
    setNote("");
  }, []);

  useEffect(() => {
    if (isOpen && receptionToEdit) {
      setItems(receptionToEdit.items);
      setName(receptionToEdit.name || "");
      setNote(receptionToEdit.note || "");
    } else if (!isOpen) {
      resetForm();
    }
  }, [isOpen, receptionToEdit, resetForm]);
  
  const handleAddOrUpdateItem = (itemToAdd: ReceptionItem, updatedProduct?: Product) => {
     if(updatedProduct) {
        onUpdateProduct(updatedProduct);
     }
     setItems(prevItems => {
        const existingItemIndex = prevItems.findIndex(i => i.productId === itemToAdd.productId);
        if(existingItemIndex > -1) {
            const newItems = [...prevItems];
            newItems[existingItemIndex] = itemToAdd;
            return newItems;
        } else {
            return [...prevItems, itemToAdd];
        }
     });
     setEditingItem(null);
     setIsProductSelectorOpen(true);
  }
  
  const handleSubmit = (status: ReceptionStatus) => {
    const finalItems = items.filter(item => item.quantity > 0);
    if (finalItems.length === 0 && !note) {
      return;
    }
    onSave(finalItems, status, receptionToEdit || undefined, name, note);
    setIsOpen(false);
  };
  
  const handleOpenChange = (open: boolean) => {
    if (!open) {
        if(items.length > 0 || note || name) {
            setIsCancelAlertOpen(true);
        } else {
            setIsOpen(false);
        }
    } else {
        setIsOpen(true);
    }
  };

  const confirmClose = () => {
      setIsOpen(false);
      setIsCancelAlertOpen(false);
      resetForm();
  }

  const handleEditItem = (item: ReceptionItem) => {
    const product = products.find(p => p.id === item.productId);
    if(product) {
      setEditingItem(product);
    }
  };
  
  const handleRemoveItem = (productId: string) => {
    setItems(items.filter(item => item.productId !== productId));
  };


  const itemsWithPositiveQuantity = items.filter(item => item.quantity > 0);
  
  const handleOpenEditForm = (product: Product) => {
    setZoomedProduct(null);
    setProductToEditInForm(product);
  }
  
 const handleSaveProduct = async (productData: Omit<Product, 'id' | 'image'>, newImage?: string) => {
    if (isNewProductFlow) {
        const newProduct = await onAddProduct(productData, newImage, 0);
        if (newProduct) {
            setProductToEditInForm(null);
            setIsNewProductFlow(false);
            setEditingItem(newProduct);
        }
    } else if (productToEditInForm) {
        onUpdateProduct({ ...productToEditInForm, ...productData }, newImage);
        setProductToEditInForm(null);
    }
  };

  const handleDeleteProductFromForm = (productId: string) => {
    onDeleteProduct(productId);
    setProductToEditInForm(null);
  };
  
  const handleAddNewProduct = () => {
    setIsProductSelectorOpen(false);
    setIsNewProductFlow(true);
    setProductToEditInForm(null);
  };
  
  const handleScannedProduct = (product: Product) => {
    setIsProductSelectorOpen(false);
    setEditingItem(product);
  };
  

  return (
    <>
      <Dialog open={isOpen} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-2xl h-[90vh] flex flex-col" onPointerDownOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{receptionToEdit ? (isValidationFlow ? "Valider la réception" : "Modifier le bon de réception") : (initialStatus === 'Demande' ? 'Créer une demande' : 'Créer un bon de réception')}</DialogTitle>
             <DialogDescription>
                Ajoutez ou modifiez les produits reçus et leurs quantités.
             </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4 flex-grow min-h-0 pt-4">
            <Button variant="outline" onClick={() => setIsProductSelectorOpen(true)}>
                <Plus className="mr-2 h-4 w-4"/>
                Ajouter/Modifier des produits
            </Button>
            
            <h3 className="text-lg font-semibold flex-shrink-0">Produits ({itemsWithPositiveQuantity.length})</h3>
            <ScrollArea className="flex-grow border rounded-md">
                <div className="p-4 space-y-2">
                    {itemsWithPositiveQuantity.length === 0 ? (
                        <p className="text-center text-muted-foreground py-8">Aucun produit ajouté.</p>
                    ) : (
                        itemsWithPositiveQuantity.map(item => {
                            const product = products.find(p => p.id === item.productId);
                            if (!product) return null;
                            return (
                                <div key={item.productId} className="flex items-center gap-2 p-2 border rounded-md bg-card">
                                    <div className="relative group cursor-pointer flex-shrink-0" onClick={() => setZoomedProduct(product)}>
                                    <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md object-cover aspect-square" />
                                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                                        <ZoomIn className="h-5 w-5 text-white"/>
                                    </div>
                                </div>
                                <div className="flex-grow min-w-0">
                                    <p className="font-medium text-sm truncate">{product.name}</p>
                                    <p className="text-xs text-muted-foreground">Qté: {item.quantity}</p>
                                </div>
                                 <div className="flex gap-1">
                                    <Button type="button" variant="outline" size="icon" className="h-8 w-8 shrink-0" onClick={() => handleEditItem(item)}><Pencil className="h-4 w-4" /></Button>
                                    <Button type="button" variant="destructive" size="icon" className="h-8 w-8 shrink-0" onClick={() => handleRemoveItem(item.productId)}><Trash2 className="h-4 w-4" /></Button>
                                 </div>
                                </div>
                            )
                        })
                    )}
                </div>
            </ScrollArea>
          </div>

          <DialogFooter className="pt-4 border-t flex-shrink-0 items-center justify-end gap-2">
            {isDemandMode ? (
              <Button onClick={() => handleSubmit("Demande")} disabled={itemsWithPositiveQuantity.length === 0}>
                {receptionToEdit ? "Sauvegarder la Demande" : "Créer la Demande"}
              </Button>
            ) : (
              <>
                <Button type="button" variant="secondary" onClick={() => handleSubmit("En attente")} disabled={itemsWithPositiveQuantity.length === 0}>
                  Sauvegarder
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" disabled={itemsWithPositiveQuantity.length === 0}>Valider la réception</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Confirmer la validation ?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Le statut de la réception passera à "Préparation". Les prix seront également mis à jour s'ils ont été modifiés et un PDF sera généré.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Annuler</AlertDialogCancel>
                      <AlertDialogAction onClick={() => handleSubmit("Préparation")}>Confirmer</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
        <ProductSelectorDialog
            isOpen={isProductSelectorOpen}
            onOpenChange={setIsProductSelectorOpen}
            products={products}
            suppliers={suppliers}
            items={items}
            onValidate={isDemandMode ? setItems : undefined}
            onAddNewProduct={handleAddNewProduct}
            onZoom={setZoomedProduct}
            onScan={handleScannedProduct}
            isSingleSelectMode={!isDemandMode}
            receptions={receptions}
            orders={orders}
            onAddToCart={onAddToCart}
        />

      <AlertDialog open={isCancelAlertOpen} onOpenChange={setIsCancelAlertOpen}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
                <AlertDialogDescription>
                    Si vous annulez, les modifications de cette réception seront perdues.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Rester</AlertDialogCancel>
                <AlertDialogAction onClick={confirmClose}>Annuler</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {editingItem && (
        <ReceptionItemDialog
            key={editingItem.id}
            product={editingItem}
            receptionItem={items.find(i => i.productId === editingItem.id)}
            onClose={() => {
                setEditingItem(null);
                setIsProductSelectorOpen(true);
            }}
            onSave={handleAddOrUpdateItem}
            isDemandMode={isDemandMode}
        />
      )}
      
      <ProductDetailDialog
        product={zoomedProduct}
        locations={locations}
        suppliers={suppliers}
        onOpenChange={() => setZoomedProduct(null)}
        onEdit={handleOpenEditForm}
        onDemand={onDemandProduct}
      />

       <ProductForm 
            isOpen={isNewProductFlow || !!productToEditInForm} 
            setIsOpen={(open) => {
                if (!open) {
                    setProductToEditInForm(null);
                    setIsNewProductFlow(false);
                }
            }}
            productToEdit={productToEditInForm} 
            onSave={handleSaveProduct}
            onDelete={handleDeleteProductFromForm}
            categories={categories}
            locations={locations}
            suppliers={suppliers}
            rayons={rayons}
            allProducts={products}
        />
    </>
  );
}

    