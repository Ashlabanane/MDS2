

"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import dynamic from 'next/dynamic';
import type { Product, OrderItem, Category, Order, OrderStatus, Rayon, Supplier, Location } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { AlertDialog, AlertDialogTrigger, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter } from "@/components/ui/alert-dialog";
import { X, Search, ListTree, CheckCircle, PlusCircle, ScanLine, Building, Eye, Plus, Minus, ZoomIn, Package, Warehouse, Users, CalendarClock, Pencil, Check, Link as LinkIcon, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "../ui/scroll-area";
import OrderRequestItems from "./OrderRequestItems";
import Image from "next/image";
import { Badge } from "../ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "../ui/label";
import { useIsMobile } from "@/hooks/use-mobile";
import { normalizeString } from "@/lib/utils";
import { useDebounce } from "@/hooks/use-debounce";
import ProductDetailDialog from "../products/ProductDetailDialog";
import ProductForm from "../products/ProductForm";
import { useToast } from "@/hooks/use-toast";


const BarcodeScanner = dynamic(() => import('../products/BarcodeScanner'), { ssr: false });

type OrderRequestFormProps = {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  products: Product[];
  categories: Category[];
  rayons: Rayon[];
  locations: Location[];
  suppliers: Supplier[];
  orderToEdit?: Order | null;
  onSave: (items: Omit<OrderItem, 'quantity'>[], status: OrderStatus, orderToUpdate?: Order, name?: string) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  onAddProduct: (product: Omit<Product, 'id' | 'image' | 'stock'>, newImage?: string, initialStock?: number) => Promise<Product | undefined>;
  onDemandProduct: (product: Product, quantity: number) => void;
};

type NewOrderItem = Omit<OrderItem, 'productName' | 'quantity'>;

function MobileProductSearch({ products, onAdd, onCancel }: { products: Product[], onAdd: (product: Product, quantity: number) => void, onCancel: () => void }) {
    const [search, setSearch] = useState("");
    const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
    const [quantity, setQuantity] = useState<number | string>(1);

    const filteredProducts = useMemo(() => {
        const trimmedSearch = search.trim();
        if (trimmedSearch.length < 3) return [];
        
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
        
        const barcodeMatch = products.find(p => productHasBarcode(p, trimmedSearch));
        if (barcodeMatch) return [barcodeMatch];

        const normalizedSearch = normalizeString(search);
        return products.filter(p => normalizeString(p.name).includes(normalizedSearch));
    }, [search, products]);


    const handleAddClick = () => {
        if (selectedProduct && Number(quantity) > 0) {
            onAdd(selectedProduct, Number(quantity));
        }
    };

    return (
        <Dialog open={true} onOpenChange={(open) => !open && onCancel()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Ajouter un produit à la commande</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                    <div className="relative">
                         <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                        <Input
                            placeholder="Rechercher un produit..."
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setSelectedProduct(null);
                            }}
                            className="pl-10"
                        />
                    </div>
                    {search && (
                        <ScrollArea className="h-40 border rounded-md">
                            {filteredProducts.map(p => (
                                <div key={p.id} className="p-2 hover:bg-muted cursor-pointer" onClick={() => { setSelectedProduct(p); setSearch(p.name) }}>
                                    {p.name.toUpperCase()}
                                </div>
                            ))}
                        </ScrollArea>
                    )}
                    {selectedProduct && (
                        <div>
                            <Label htmlFor="quantity">Quantité pour {selectedProduct.name.toUpperCase()}</Label>
                            <Input id="quantity" type="number" value={quantity} onChange={e => setQuantity(e.target.value)} min="1" />
                        </div>
                    )}
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={onCancel}>Annuler</Button>
                    <Button onClick={handleAddClick} disabled={!selectedProduct || !quantity || Number(quantity) <= 0}>Ajouter</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function AssignBarcodeDialog({
    isOpen,
    onOpenChange,
    products,
    unmatchedBarcode,
    onAssign,
}: {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    products: Product[];
    unmatchedBarcode: string;
    onAssign: (product: Product, barcode: string) => void;
}) {
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebounce(search, 300);

    const filteredProducts = useMemo(() => {
        if (debouncedSearch.length < 3) return [];
        const normalizedSearch = normalizeString(debouncedSearch);
        return products.filter(p => normalizeString(p.name).includes(normalizedSearch));
    }, [debouncedSearch, products]);

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-xl h-[70vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Assigner le code-barres</DialogTitle>
                    <DialogDescription>
                        Assigner le code <span className="font-mono bg-muted px-1 rounded-sm">{unmatchedBarcode}</span> à un produit existant.
                    </DialogDescription>
                </DialogHeader>
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                    <Input placeholder="Rechercher un produit..." value={search} onChange={e => setSearch(e.target.value)} className="pl-10" />
                </div>
                <ScrollArea className="flex-grow border rounded-md">
                    <div className="p-2 space-y-1">
                        {filteredProducts.map(product => (
                            <div key={product.id} className="flex items-center p-2 rounded-md hover:bg-muted">
                                <Image src={product.image} alt={product.name} width={32} height={32} className="rounded object-cover" />
                                <span className="flex-grow ml-2">{product.name}</span>
                                <Button size="sm" onClick={() => onAssign(product, unmatchedBarcode)}>Sélectionner</Button>
                            </div>
                        ))}
                    </div>
                </ScrollArea>
            </DialogContent>
        </Dialog>
    );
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
  const [items, setItems] = useState<NewOrderItem[]>([]);
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({});
  const [isCancelAlertOpen, setIsCancelAlertOpen] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const debouncedSearchQuery = useDebounce(inputValue, 300);
  const { toast } = useToast();
  const [isNewProductFlow, setIsNewProductFlow] = useState(false);
  const [isAssignBarcodeFlow, setIsAssignBarcodeFlow] = useState(false);
  
  const [orderAsUnitsDraft, setOrderAsUnitsDraft] = useState<Record<string, boolean>>({});
  
  const selectableProducts = useMemo(() => allProducts.filter(p => !p.isStandby), [allProducts]);

  useEffect(() => {
    if (!Object.keys(quantityDrafts).length) {
      return;
    }
    const validIds = new Set(items.map((item) => `${item.productId}-${item.orderAsUnits}`));
    let mutated = false;
    const next = { ...quantityDrafts };
    Object.keys(next).forEach((key) => {
      if (!validIds.has(key)) {
        delete next[key];
        mutated = true;
      }
    });
    if (mutated) {
      setQuantityDrafts(next);
    }
  }, [items, quantityDrafts]);
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);
  const [selectorType, setSelectorType] = useState<'category' | 'rayon' | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isItemListOpen, setIsItemListOpen] = useState(false);
  const [zoomedProduct, setZoomedProduct] = useState<Product | null>(null);
  const [productToEditInForm, setProductToEditInForm] = useState<Product | null>(null);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [unmatchedBarcode, setUnmatchedBarcode] = useState<string | null>(null);
  
  const [lastAddedProduct, setLastAddedProduct] = useState<Product | null>(null);
  const [recommendations, setRecommendations] = useState<Product[]>([]);
  const [isGeneratingRecommendations, setIsGeneratingRecommendations] = useState(false);

  const isMobile = useIsMobile();

  useEffect(() => {
    if (isOpen && orderToEdit) {
      setItems(orderToEdit.items.map(({ productName, quantity, deliveredQuantity, ...rest}) => rest));
    } else if (!isOpen) {
      resetForm();
    }
  }, [isOpen, orderToEdit]);


  const resetForm = () => {
    setItems([]);
    setInputValue("");
    setOrderAsUnitsDraft({});
    setUnmatchedBarcode(null);
    setLastAddedProduct(null);
    setRecommendations([]);
  };

  const handleCloseDialog = (openState: boolean) => {
    if (!openState) {
        if(items.length > 0) {
            setIsCancelAlertOpen(true);
        } else {
            setIsOpen(false);
        }
    } else {
        setIsOpen(true);
    }
  };

  const confirmClose = () => {
    setIsCancelAlertOpen(false);
    setIsOpen(false);
  };
  
  const handleQuantityChange = useCallback((productId: string, newQuantity: number | string, asUnits: boolean) => {
    const product = allProducts.find(p => p.id === productId);
    if (!product) return;
    
    const draftKey = `${productId}-${asUnits}`;
    let quantity;

    if (typeof newQuantity === 'string') {
        if (newQuantity === '') {
            setQuantityDrafts(prev => ({ ...prev, [draftKey]: '' }));
            return;
        }
        const parsed = Number(newQuantity);
        if (isNaN(parsed)) return;
        quantity = parsed;
    } else {
        quantity = newQuantity;
    }

    if (quantity < 0) quantity = 0;

    setQuantityDrafts(prev => {
        const next = { ...prev };
        delete next[draftKey];
        return next;
    });

    setItems(prev => {
        const existingIndex = prev.findIndex(item => item.productId === productId && item.orderAsUnits === asUnits);
        
        if (existingIndex > -1) {
            const updatedItems = [...prev];
            if (quantity === 0) {
                updatedItems.splice(existingIndex, 1);
            } else {
                updatedItems[existingIndex] = { ...updatedItems[existingIndex], originalQuantity: quantity };
            }
            if(quantity > 0) setLastAddedProduct(product);
            return updatedItems;
        } else if (quantity > 0) {
            if(quantity > 0) setLastAddedProduct(product);
            return [...prev, { productId, originalQuantity: quantity, orderAsUnits: asUnits }];
        }
        return prev;
    });
}, [allProducts]);
  
  const handleToggleOrderAsUnits = (productId: string) => {
    setOrderAsUnitsDraft(prev => {
        const currentIsUnits = prev[productId] ?? !allProducts.find(p => p.id === productId)?.isPack;
        return {
            ...prev,
            [productId]: !currentIsUnits
        }
    });
  };

  const handleRemoveItem = (productId: string, asUnits: boolean) => {
      setItems(items.filter(item => !(item.productId === productId && item.orderAsUnits === asUnits)));
  }
  
   const handleScan = (barcode: string) => {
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
    const product = allProducts.find(p => productHasBarcode(p, barcode));
    if (product) {
        const orderAsUnits = !product.isPack; // Default to units unless it's a carton barcode (which we can't distinguish here easily without more info)
        const existingItem = items.find(i => i.productId === product.id && i.orderAsUnits === orderAsUnits);
        const newQuantity = (existingItem?.originalQuantity || 0) + 1;
        handleQuantityChange(product.id, newQuantity, orderAsUnits);
        toast({
            title: "Produit ajouté",
            description: `${product.name} (Qté: ${newQuantity})`,
        });
        if (isMobile) {
            setIsScannerOpen(false);
            setIsMobileSearchOpen(true);
        }
    } else {
        toast({
            variant: "destructive",
            title: "Produit non trouvé",
            description: "Ce code-barres est inconnu.",
        });
        setUnmatchedBarcode(barcode);
    }
    setIsScannerOpen(false);
  }
  
  const openScanner = () => {
    setInputValue("");
    setUnmatchedBarcode(null);
    setIsScannerOpen(true);
  }

  const handleSubmit = (status: OrderStatus) => {
    const finalItems = items
      .filter(item => item.originalQuantity > 0)
      .map(item => {
        const product = allProducts.find(p => p.id === item.productId);
        return {
          ...item,
          productName: product?.name || 'Produit inconnu',
        };
      });

    if (finalItems.length === 0) {
      return;
    }
    
    onSave(finalItems, status, orderToEdit || undefined);
    setIsOpen(false);
  };

  const handleAddFromSelector = (selectedItems: NewOrderItem[]) => {
      setItems(selectedItems);
  };
  
 const searchResults = useMemo(() => {
    const trimmedSearch = debouncedSearchQuery.trim();
    if (trimmedSearch.length < 3) return [];
    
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

    const barcodeMatch = allProducts.find(p => productHasBarcode(p, trimmedSearch));

    if (barcodeMatch) {
      setUnmatchedBarcode(null);
      return [barcodeMatch];
    }
    
    const normalizedSearch = normalizeString(trimmedSearch);
    const tokens = normalizedSearch.split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      return [];
    }

    const nameResults = selectableProducts.filter(p => {
        const normalizedName = normalizeString(p.name);
        return tokens.every(token => normalizedName.includes(token));
    });
    
    if (nameResults.length === 0 && /^\d{8,14}$/.test(trimmedSearch)) {
        setUnmatchedBarcode(trimmedSearch);
    } else {
        setUnmatchedBarcode(null);
    }

    return nameResults;
}, [debouncedSearchQuery, allProducts, selectableProducts]);

  const openSelector = (type: 'category' | 'rayon') => {
      setSelectorType(type);
      setIsSelectorOpen(true);
  }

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
            setUnmatchedBarcode(null);
            setInputValue("");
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
  
  const handleAddProductToOrder = (product: Product, quantity: number) => {
    const orderAsUnits = !product.isPack;
    const existingItem = items.find(i => i.productId === product.id && i.orderAsUnits === orderAsUnits);
    const newQuantity = (existingItem?.originalQuantity || 0) + quantity;
    handleQuantityChange(product.id, newQuantity, orderAsUnits);
    setIsMobileSearchOpen(false);
    toast({
        title: "Produit ajouté",
        description: `${product.name} (Qté: ${newQuantity})`,
    });
};

  const handleAssignBarcode = (product: Product, barcode: string) => {
    const updatedProduct = { ...product };
    if (!updatedProduct.barcode2) {
        updatedProduct.barcode2 = barcode;
    } else if (!updatedProduct.cartonBarcode1) {
        updatedProduct.cartonBarcode1 = barcode;
    } else if (!updatedProduct.cartonBarcode2) {
        updatedProduct.cartonBarcode2 = barcode;
    } else {
        toast({
            variant: "destructive",
            title: "Aucun emplacement de code-barres disponible",
            description: `Tous les champs de code-barres pour "${product.name}" sont déjà remplis.`
        });
        return;
    }
    
    onUpdateProduct(updatedProduct);
    toast({
        title: "Code-barres assigné",
        description: `Le code ${barcode} a été ajouté à "${product.name}".`
    });
    setUnmatchedBarcode(null);
    setInputValue(product.name);
    setIsAssignBarcodeFlow(false);
  }

  const itemsWithPositiveQuantity = items.filter(item => item.originalQuantity > 0);

  const handleDone = () => {
    setInputValue('');
    searchInputRef.current?.focus();
  };
  
   const renderProductSearchItem = (product: Product) => {
      const isPack = product.isPack;
      const orderAsUnits = orderAsUnitsDraft[product.id] ?? !isPack;
      const item = items.find(i => i.productId === product.id && i.orderAsUnits === orderAsUnits);
      const isAdded = !!item;
      const draftKey = `${product.id}-${orderAsUnits}`;
      const hasDraft = quantityDrafts[draftKey] !== undefined;

      const renderRow = () => {
          const content = (
              <div className="flex items-center gap-1 justify-end">
                  {isAdded ? (
                      <div className="flex items-center gap-1">
                          <Button type="button" variant="outline" size="icon" className="h-7 w-7 shrink-0" onClick={() => handleQuantityChange(product.id, (item?.originalQuantity || 0) - 1, orderAsUnits)}>
                              <Minus className="h-4 w-4" />
                          </Button>
                          <Input
                              type="number"
                              value={hasDraft ? quantityDrafts[draftKey] : (item.originalQuantity || '')}
                              onChange={(e) => handleQuantityChange(product.id, e.target.value, orderAsUnits)}
                              className="w-10 h-7 text-center text-sm"
                              placeholder="0"
                          />
                          <Button type="button" variant="outline" size="icon" className="h-7 w-7 shrink-0" onClick={() => handleQuantityChange(product.id, (item?.originalQuantity || 0) + 1, orderAsUnits)}>
                              <Plus className="h-4 w-4" />
                          </Button>
                      </div>
                  ) : (
                      <Button size="sm" className="h-7 px-2" onClick={() => handleQuantityChange(product.id, 1, orderAsUnits)}>Ajouter</Button>
                  )}
              </div>
          );

          if (isMobile) {
              return <div className="shrink-0">{content}</div>;
          }
          return <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>{content}</div>;
      }
      
      const commonProductInfo = (
           <div className="flex items-center gap-2 p-1 rounded-md min-w-0">
                <div className="relative group cursor-pointer flex-shrink-0" onClick={() => setZoomedProduct(product)}>
                    <Image src={product.image} alt={product.name} width={28} height={28} className="rounded object-cover aspect-square w-7 h-7"/>
                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                        <ZoomIn className="h-4 w-4 text-white"/>
                    </div>
                </div>
                <div className="flex-1 min-w-0">
                    <p className="font-semibold text-xs truncate" title={product.name}>{product.name}</p>
                    <div className="flex items-center gap-1">
                        <Badge variant={product.stock === 0 ? "destructive" : "outline"} className="text-[9px] h-4">Stock: {product.stock.toString()}</Badge>
                        {isPack && <button type="button" className="text-[10px] text-blue-600 hover:underline" onClick={() => handleToggleOrderAsUnits(product.id)}>
                            {orderAsUnits ? 'Unité' : 'Pack'}
                        </button>}
                    </div>
                </div>
            </div>
      )
      
      if(isMobile) {
        return (
             <div key={`${product.id}-${orderAsUnits}`} className="flex items-center justify-between gap-2 border-b pb-2 last:border-b-0">
                <div className="min-w-0 flex-1">{commonProductInfo}</div>
                {renderRow()}
            </div>
        )
      }

      // Desktop layout
      return (
        <div key={`${product.id}-${orderAsUnits}`} className="flex items-center gap-2 p-1 rounded-md hover:bg-muted">
            <div className="relative group cursor-pointer flex-shrink-0" onClick={() => setZoomedProduct(product)}>
                <Image src={product.image} alt={product.name} width={32} height={32} className="rounded object-cover aspect-square" data-ai-hint="grocery product" />
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                    <ZoomIn className="h-5 w-5 text-white"/>
                </div>
            </div>
            <div className="flex-grow flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div className="flex-grow">
                    <span className="flex-grow">{product.name}</span>
                     <Badge variant={product.stock === 0 ? "destructive" : "outline"} className="text-[10px] ml-2">Stock: {product.stock.toString()}</Badge>
                      {isPack && <button type="button" className="text-xs text-blue-600 hover:underline ml-2" onClick={() => handleToggleOrderAsUnits(product.id)}>
                          {orderAsUnits ? 'Unité' : 'Pack'}
                      </button>}
                </div>
                 {renderRow()}
            </div>
        </div>
      );
    };

    const commonSearchArea = (
      <div className="flex-grow min-h-0">
          <ScrollArea className="h-full border rounded-md">
              <div className="p-2 space-y-1">
                  {debouncedSearchQuery.trim().length >= 3 ? (
                      searchResults.length > 0 ? (
                          searchResults.map(renderProductSearchItem)
                      ) : (
                        unmatchedBarcode ? (
                            <div className="text-center text-muted-foreground p-4 space-y-2">
                                <p>Code-barres non trouvé : <span className="font-mono text-foreground">{unmatchedBarcode}</span></p>
                                <div className="flex flex-col sm:flex-row gap-2 justify-center">
                                    <Button onClick={() => {
                                        setIsOpen(false);
                                        setIsNewProductFlow(true);
                                        setProductToEditInForm({ barcode1: unmatchedBarcode } as Product);
                                    }}>
                                        <PlusCircle className="mr-2 h-4 w-4" />
                                        Créer un nouveau produit
                                    </Button>
                                    <Button variant="outline" onClick={() => setIsAssignBarcodeFlow(true)}>
                                        <LinkIcon className="mr-2 h-4 w-4" />
                                        Assigner à un produit
                                    </Button>
                                </div>
                            </div>
                        ) : (
                           <p className="text-center text-muted-foreground p-4">Aucun produit trouvé.</p>
                        )
                      )
                  ) : (
                      <div className="flex items-center justify-center h-full text-muted-foreground">
                          <p>Recherchez un produit pour commencer.</p>
                      </div>
                  )}
              </div>
          </ScrollArea>
      </div>
  );
  
  const renderDesktopLayout = () => (
    <div className="flex-grow min-h-0 md:grid md:grid-cols-2 lg:grid-cols-5 gap-6 pt-4">
      <div className="md:col-span-1 lg:col-span-3 flex flex-col gap-4 min-h-0">
          <div className="flex gap-2">
              <div className="relative flex-grow">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                  <Input 
                      ref={searchInputRef}
                      type="search"
                      placeholder="Rechercher (3+ caractères)..." 
                      className="pl-10 text-base"
                      value={inputValue}
                      onChange={(e) => setInputValue(e.target.value)}
                  />
                   {inputValue && (
                      <Button
                          variant="ghost"
                          size="icon"
                          className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7"
                          onClick={() => setInputValue("")}
                      >
                          <X className="h-4 w-4" />
                      </Button>
                  )}
              </div>
               <Button variant="outline" size="icon" onClick={handleDone}>
                  <CheckCircle className="h-5 w-5" />
              </Button>
               <Button variant="outline" size="icon" onClick={openScanner}>
                  <ScanLine className="h-5 w-5" />
              </Button>
               <Popover>
                  <PopoverTrigger asChild>
                      <Button variant="outline">
                          <ListTree className="mr-2 h-4 w-4" />
                          Recherche par type
                      </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-56 p-2">
                      <div className="grid gap-2">
                          <Button variant="ghost" className="justify-start" onClick={() => openSelector('category')}>
                              <ListTree className="mr-2 h-4 w-4" />
                              Par Catégorie
                          </Button>
                          <Button variant="ghost" className="justify-start" onClick={() => openSelector('rayon')}>
                              <Building className="mr-2 h-4 w-4" />
                              Par Rayon
                          </Button>
                      </div>
                  </PopoverContent>
              </Popover>
          </div>
           {commonSearchArea}
      </div>
      <div className="md:col-span-1 lg:col-span-2 flex flex-col gap-4 min-h-0">
           <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold">Produits ({itemsWithPositiveQuantity.length})</h3>
              <Button variant="outline" size="sm" onClick={() => setIsItemListOpen(true)}>
                  <Eye className="mr-2 h-4 w-4" /> Voir la liste
              </Button>
          </div>
          <div className="flex-grow min-h-0">
            <OrderRequestItems 
                items={items.sort((a,b) => (allProducts.find(p => p.id === a.productId)?.name || '').localeCompare(allProducts.find(p => p.id === b.productId)?.name || ''))}
                products={allProducts}
                onQuantityChange={handleQuantityChange}
                onRemove={handleRemoveItem}
                onZoom={setZoomedProduct}
                onToggleOrderAsUnits={handleToggleOrderAsUnits}
                viewMode="compact"
                quantityDrafts={quantityDrafts}
            />
          </div>
          
      </div>
    </div>
  );

  const renderMobileLayout = () => (
       <div className="flex-grow min-h-0 flex flex-col gap-4 pt-4">
          <div className="flex gap-2">
              <div className="relative flex-grow">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                  <Input
                      ref={searchInputRef}
                      type="search"
                      placeholder="Rechercher..." 
                      className="pl-10 text-base"
                      value={inputValue}
                      onChange={(e) => setInputValue(e.target.value)}
                  />
                   {inputValue && (
                      <Button variant="ghost" size="icon" className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7" onClick={() => setInputValue("")}><X className="h-4 w-4" /></Button>
                   )}
              </div>
              <Button variant="outline" size="icon" onClick={handleDone}><CheckCircle className="h-5 w-5" /></Button>
              <Button variant="outline" size="icon" onClick={openScanner}><ScanLine className="h-5 w-5" /></Button>
              <Popover>
                  <PopoverTrigger asChild>
                      <Button variant="outline" size="icon"><ListTree className="h-5 w-5" /></Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-56 p-2">
                      <div className="grid gap-2">
                          <Button variant="ghost" className="justify-start" onClick={() => openSelector('category')}><ListTree className="mr-2 h-4 w-4" /> Par Catégorie</Button>
                          <Button variant="ghost" className="justify-start" onClick={() => openSelector('rayon')}><Building className="mr-2 h-4 w-4" /> Par Rayon</Button>
                      </div>
                  </PopoverContent>
              </Popover>
          </div>
          {commonSearchArea}
           
          <div className="flex justify-between items-center border-t pt-2">
              <h3 className="text-lg font-semibold">Produits ({itemsWithPositiveQuantity.length})</h3>
              <Button variant="outline" size="sm" onClick={() => setIsItemListOpen(true)}>
                  <Eye className="mr-2 h-4 w-4" /> Voir la liste
              </Button>
          </div>
       </div>
  );
  
  return (
    <>
      <Dialog open={isOpen} onOpenChange={handleCloseDialog}>
        <DialogContent className="max-w-4xl h-[90vh] flex flex-col" onPointerDownOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{orderToEdit ? "Modifier le bon de commande" : "Créer un bon de commande"}</DialogTitle>
             <DialogDescription>
                Recherchez des produits ou parcourez les rayons/catégories pour les ajouter à votre commande.
             </DialogDescription>
          </DialogHeader>

          {isMobile ? renderMobileLayout() : renderDesktopLayout()}


          <DialogFooter className="pt-4 border-t flex-shrink-0 items-center">
            <div className="flex-grow flex items-center justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => handleSubmit("Panier")} disabled={itemsWithPositiveQuantity.length === 0}>Mettre en attente</Button>
               <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" disabled={itemsWithPositiveQuantity.length === 0}>Terminer</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                      <AlertDialogHeader>
                          <AlertDialogTitle>Envoyer la commande ?</AlertDialogTitle>
                          <AlertDialogDescription>
                              La commande sera envoyée pour validation. Voulez-vous continuer ?
                          </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                          <AlertDialogCancel>Annuler</AlertDialogCancel>
                          <AlertDialogAction onClick={() => handleSubmit("En attente")}>Envoyer</AlertDialogAction>
                      </AlertDialogFooter>
                  </AlertDialogContent>
              </AlertDialog>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {isMobileSearchOpen && (
        <MobileProductSearch
            products={selectableProducts}
            onAdd={handleAddProductToOrder}
            onCancel={() => setIsMobileSearchOpen(false)}
        />
      )}
      
      <AlertDialog open={isCancelAlertOpen} onOpenChange={setIsCancelAlertOpen}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
                <AlertDialogDescription>
                    Si vous annulez, les modifications de cette commande seront perdues.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Rester</AlertDialogCancel>
                <AlertDialogAction onClick={confirmClose}>Annuler la sélection</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {selectorType && 
        <GenericSelectorDialog 
            isOpen={isSelectorOpen}
            setIsOpen={setIsSelectorOpen}
            type={selectorType}
            categories={categories}
            rayons={rayons}
            products={selectableProducts}
            itemsInOrder={items}
            onValidate={handleAddFromSelector}
            onZoom={setZoomedProduct}
        />
      }
      <Dialog open={isScannerOpen} onOpenChange={setIsScannerOpen}>
        <DialogContent>
            <DialogHeader><DialogTitle>Scanner un code-barres</DialogTitle></DialogHeader>
            <BarcodeScanner onScan={handleScan} />
        </DialogContent>
      </Dialog>
      <Dialog open={isItemListOpen} onOpenChange={setIsItemListOpen}>
        <DialogContent className="max-w-4xl h-[80vh] flex flex-col">
            <DialogHeader><DialogTitle>Liste des produits sélectionnés</DialogTitle></DialogHeader>
            <div className="flex-grow min-h-0">
                 <OrderRequestItems 
                    items={itemsWithPositiveQuantity}
                    products={allProducts}
                    onQuantityChange={handleQuantityChange}
                    onRemove={handleRemoveItem}
                    onZoom={setZoomedProduct}
                    onToggleOrderAsUnits={handleToggleOrderAsUnits}
                    viewMode="full"
                    quantityDrafts={quantityDrafts}
                />
            </div>
        </DialogContent>
      </Dialog>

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
            barcode={unmatchedBarcode ?? undefined}
            onSave={handleSaveProduct}
            onDelete={handleDeleteProductFromForm}
            categories={categories}
            locations={locations}
            suppliers={suppliers}
            rayons={rayons}
            allProducts={allProducts}
        />
      
      {unmatchedBarcode && (
        <AssignBarcodeDialog
            isOpen={isAssignBarcodeFlow}
            onOpenChange={setIsAssignBarcodeFlow}
            products={allProducts}
            unmatchedBarcode={unmatchedBarcode}
            onAssign={handleAssignBarcode}
        />
      )}
    </>
  );
}


type GenericSelectorDialogProps = {
    isOpen: boolean;
    setIsOpen: (isOpen: boolean) => void;
    type: 'category' | 'rayon';
    categories: Category[];
    rayons: Rayon[];
    products: Product[];
    itemsInOrder: NewOrderItem[];
    onValidate: (items: NewOrderItem[]) => void;
    onZoom: (product: Product) => void;
}

function GenericSelectorDialog({ isOpen, setIsOpen, type, categories, rayons, products, itemsInOrder, onValidate, onZoom }: GenericSelectorDialogProps) {
    const [selectedMain, setSelectedMain] = useState<string | null>(null);
    const [selectedSub, setSelectedSub] = useState<string | null>(null);
    
    const [localItems, setLocalItems] = useState<NewOrderItem[]>([]);
     const [localQuantityDrafts, setLocalQuantityDrafts] = useState<Record<string, string>>({});
     const [localOrderAsUnits, setLocalOrderAsUnits] = useState<Record<string, boolean>>({});

    useEffect(() => {
        if (isOpen) {
            setLocalItems(itemsInOrder);
            setLocalQuantityDrafts({});
            setLocalOrderAsUnits({});
        }
    }, [isOpen, itemsInOrder]);

    const handleLocalQuantityChange = useCallback((productId: string, newQuantity: number | string, asUnits: boolean) => {
        const product = products.find(p => p.id === productId);
        if (!product) return;

        const draftKey = `${productId}-${asUnits}`;

        if (typeof newQuantity === 'string') {
            if (newQuantity === '') {
                setLocalQuantityDrafts(prev => ({ ...prev, [draftKey]: '' }));
                return;
            }
            const parsed = Number(newQuantity);
            if (isNaN(parsed)) return;
            newQuantity = parsed;
        }

        const quantity = Math.max(0, Math.floor(newQuantity));

        setLocalQuantityDrafts(prev => {
            const next = { ...prev };
            delete next[draftKey];
            return next;
        });

        setLocalItems(prev => {
            const existingIndex = prev.findIndex(item => item.productId === productId && item.orderAsUnits === asUnits);
            if (quantity === 0) {
                return existingIndex !== -1 ? prev.filter((_, index) => index !== existingIndex) : prev;
            }
            if (existingIndex !== -1) {
                const updated = [...prev];
                updated[existingIndex] = { ...updated[existingIndex], originalQuantity: quantity };
                return updated;
            }
            return [...prev, { productId, originalQuantity: quantity, orderAsUnits: asUnits }];
        });
    }, [products]);

    const handleLocalToggleOrderAsUnits = (productId: string, asUnits: boolean) => {
        const item = localItems.find(i => i.productId === productId);
        if (item) {
            const newItems = localItems.filter(i => i.productId !== productId);
            setLocalItems([...newItems, { ...item, orderAsUnits: asUnits }]);
        }
        setLocalOrderAsUnits(prev => ({...prev, [productId]: asUnits }));
    };


    const mainItems = useMemo(() => {
        if (type === 'category') return categories.filter(c => !c.parentId);
        return rayons;
    }, [type, categories, rayons]);

    const subItems = useMemo(() => {
        if (type !== 'category' || !selectedMain) return [];
        const parentId = mainItems.find(c => c.name === selectedMain)?.id;
        if (!parentId) return [];
        return categories.filter(c => c.parentId === parentId);
    }, [type, selectedMain, categories, mainItems]);

    useEffect(() => {
        setSelectedSub(null);
    }, [selectedMain]);

    const productsToShow = useMemo(() => {
        if (type === 'category') {
             if (!selectedMain) return [];
            if(selectedSub && selectedSub !== 'all') {
                 return products.filter(p => p.subCategory === selectedSub);
            }
            return products.filter(p => p.category === selectedMain);
        } else {
            if (!selectedMain) return [];
            const rayon = mainItems.find(r => r.name === selectedMain);
            return products.filter(p => p.rayonId === rayon?.id);
        }
    }, [type, selectedMain, selectedSub, products, mainItems]);

    
    const handleClose = () => {
        setSelectedMain(null);
        setSelectedSub(null);
        setIsOpen(false);
    }
    
    const handleValidate = () => {
        onValidate(localItems);
        handleClose();
    }

    const renderProductItem = (product: Product) => {
      const isPack = product.isPack;
      const orderAsUnits = localOrderAsUnits[product.id] ?? !isPack;
      const item = localItems.find(i => i.productId === product.id && i.orderAsUnits === orderAsUnits);
      const isAdded = !!item;

      const renderRow = (currentAsUnits: boolean) => {
        const currentItem = localItems.find(i => i.productId === product.id && i.orderAsUnits === currentAsUnits);
        const isCurrentAdded = !!currentItem;
        const draftKey = `${product.id}-${currentAsUnits}`;
        const hasDraft = localQuantityDrafts[draftKey] !== undefined;

        return (
          <div key={`${product.id}-${currentAsUnits}`} className="flex items-center gap-1 p-1 rounded-md">
            <div className="w-10 flex-shrink-0">
                {isPack && (currentAsUnits ? <Badge variant="outline">U</Badge> : <Badge variant="secondary">P</Badge>)}
            </div>
            <div className="flex items-center gap-1 justify-end flex-grow">
                {isCurrentAdded ? (
                    <div className="flex items-center gap-1">
                        <Button type="button" variant="outline" size="icon" className="h-6 w-6 shrink-0" onClick={() => handleLocalQuantityChange(product.id, (currentItem?.originalQuantity || 0) - 1, currentAsUnits)}>
                            <Minus className="h-3 w-3" />
                        </Button>
                        <Input
                            type="number"
                            value={hasDraft ? localQuantityDrafts[draftKey] : (currentItem.originalQuantity || '')}
                            onChange={(e) => handleLocalQuantityChange(product.id, e.target.value, currentAsUnits)}
                            className="w-10 text-center h-6 text-xs"
                            placeholder="0" min="0"
                        />
                        <Button type="button" variant="outline" size="icon" className="h-6 w-6 shrink-0" onClick={() => handleLocalQuantityChange(product.id, (currentItem?.originalQuantity || 0) + 1, currentAsUnits)}>
                            <Plus className="h-4 w-4" />
                        </Button>
                    </div>
                ) : (
                    <Button size="sm" className="h-7" onClick={() => handleLocalQuantityChange(product.id, 1, currentAsUnits)}>Ajouter</Button>
                )}
            </div>
          </div>
        )
      }

      return (
        <div key={product.id} className="flex items-center gap-1 p-1 rounded-md hover:bg-muted">
            <div className="relative group cursor-pointer flex-shrink-0" onClick={() => onZoom(product)}>
                <Image src={product.image} alt={product.name} width={28} height={28} className="rounded object-cover aspect-square w-7 h-7" />
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                    <ZoomIn className="h-4 w-4 text-white" />
                </div>
            </div>
            <div className="flex-grow min-w-0">
                <p className="font-semibold text-xs truncate">{product.name}</p>
                <Badge variant={product.stock === 0 ? "destructive" : "outline"} className="text-[9px] h-4">Stock: {product.stock}</Badge>
            </div>
            {isPack ? (
                <div className="flex flex-col gap-1 border-l pl-1">
                    <Button variant="outline" size="sm" className="h-6 text-xs" onClick={() => handleLocalToggleOrderAsUnits(product.id, !orderAsUnits)}>
                          {orderAsUnits ? 'Unité' : 'Pack'}
                      </Button>
                    {renderRow(orderAsUnits)}
                </div>
            ) : renderRow(true) }
        </div>
      );
    };
    
    const title = type === 'category' ? 'Sélectionner par Catégorie' : 'Sélectionner par Rayon';

    return (
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogContent className="max-w-4xl h-[90vh] flex flex-col" onPointerDownOutside={(e) => e.preventDefault()}>
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>
                        Filtrez et ajoutez ou modifiez les quantités des produits pour votre commande.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex gap-4 pt-4">
                    <Select onValueChange={setSelectedMain} value={selectedMain || ""}>
                        <SelectTrigger className="w-full">
                            <SelectValue placeholder={type === 'category' ? "Choisir une catégorie" : "Choisir un rayon"} />
                        </SelectTrigger>
                        <SelectContent>
                            {mainItems.map(item => (
                                <SelectItem key={item.id} value={item.name}>{item.name}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {type === 'category' && (
                        <Select onValueChange={setSelectedSub} value={selectedSub || ""} disabled={!selectedMain}>
                            <SelectTrigger className="w-full">
                                <SelectValue placeholder="Choisir une sous-catégorie (optionnel)" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Toutes les sous-catégories</SelectItem>
                                {subItems.map(cat => (
                                    <SelectItem key={cat.id} value={cat.name}>{cat.name}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                </div>

                <div className="flex-grow min-h-0 py-4">
                     <ScrollArea className="h-full pr-4 border rounded-md">
                        <div className="p-4 space-y-2">
                            {productsToShow.length > 0 ? (
                                productsToShow.map(renderProductItem)
                            ) : (
                                <div className="flex items-center justify-center h-full text-muted-foreground">
                                    <p>Veuillez faire une sélection.</p>
                                </div>
                            )}
                        </div>
                    </ScrollArea>
                </div>
                <DialogFooter>
                    <span className="mr-auto text-sm text-muted-foreground">{localItems.filter(i => i.originalQuantity > 0).length} article(s) dans la commande</span>
                    <Button variant="outline" onClick={handleClose}>Annuler</Button>
                    <AlertDialog>
                       <AlertDialogTrigger asChild>
                           <Button>Valider</Button>
                        </AlertDialogTrigger>
                       <AlertDialogContent>
                         <AlertDialogHeader>
                            <AlertDialogTitle>Confirmer la sélection ?</AlertDialogTitle>
                         </AlertDialogHeader>
                         <AlertDialogFooter>
                           <AlertDialogCancel>Annuler</AlertDialogCancel>
                           <AlertDialogAction onClick={handleValidate}>Confirmer</AlertDialogAction>
                         </AlertDialogFooter>
                       </AlertDialogContent>
                    </AlertDialog>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
