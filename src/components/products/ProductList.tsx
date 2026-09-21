
"use client";

import { useState, useMemo, useEffect, useRef, useDeferredValue, useCallback } from "react";
import dynamic from 'next/dynamic';
import Image from "next/image";
import type { Order, Product, Category, Location, Supplier, Rayon, ViewMode, Reception, ReceptionStatus, ReceptionItem, StockAlert } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Plus, Search, ScanLine, Pencil, Warehouse, Users, ListTree, PackageX, Archive, CalendarClock, ZoomIn, Package, X, BadgePercent, Minus, Check, Trash2, PauseCircle, PlayCircle, Hourglass, ArrowUp, ArrowDown, TrendingUp, Send, AlertTriangle, Sparkles } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import ProductForm from "./ProductForm";
import BarcodeEditForm from "./BarcodeEditForm";
import { DlcPicker } from "./StockEditDialog";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDistanceToNow, differenceInDays, parseISO, format, isPast } from 'date-fns';
import { fr } from 'date-fns/locale';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Label } from "../ui/label";
import { calculateMargin, normalizeString } from "@/lib/utils";
import { useDebounce } from "@/hooks/use-debounce";
import ProductDetailDialog from './ProductDetailDialog';
import { useToast } from "@/hooks/use-toast";
import { ScrollArea } from "../ui/scroll-area";
import AlertsTab from '../alerts/AlertsTab';
import PriceTagGenerator from "./PriceTagGenerator";


const BarcodeScanner = dynamic(() => import('../products/BarcodeScanner'), { ssr: false });

type ProductListProps = {
  products: Product[];
  orders: Order[];
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: Rayon[];
  receptions: Reception[];
  stockAlerts: StockAlert[];
  onAddProduct: (product: Omit<Product, 'id' | 'image' >, newImage?: string) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  onUpdateStock: (productId: string, newStock: number, dlc?: string) => void;
  onUpdateProductDetails: (productId: string, updates: Partial<Product>) => void;
  onAddToCart: (productId: string, quantity: number, orderAsUnits: boolean) => void;
  onToggleStandby: (productId: string, isStandby: boolean) => void;
  onDemandProduct: (product: Product, quantity: number) => void;
  demandedQuantities: Map<string, number>;
  onSaveStockAlert: (alertData: Omit<StockAlert, 'id' | 'date' | 'creator' | 'status'>, alertId?: string) => void;
  onResolveStockAlert: (alertId: string, resolvedItems: { productId: string, stockMagasin: number, stockReserve: number }[]) => void;
  onDeleteStockAlert: (alertId: string) => void;
};

type AddToCartState = {
  productId: string;
  quantity: number | string;
  orderAsUnits: boolean;
}

const SEARCH_RESULT_BATCH = 80;
const SEARCH_RESULT_INCREMENT = 60;


export default function ProductList({
  products,
  orders,
  categories,
  locations,
  suppliers,
  rayons,
  receptions,
  stockAlerts,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onUpdateStock,
  onUpdateProductDetails,
  onAddToCart,
  onToggleStandby,
  onDemandProduct,
  demandedQuantities: parentDemandedQuantities,
  onSaveStockAlert,
  onResolveStockAlert,
  onDeleteStockAlert,
}: ProductListProps) {
  const { userRole } = useAuth();
  const { toast } = useToast();
  const [searchValue, setSearchValue] = useState("");
  const debouncedSearchTerm = useDebounce(searchValue, 300);
  const deferredSearchTerm = useDeferredValue(debouncedSearchTerm);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isBarcodeFormOpen, setIsBarcodeFormOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);
  const [scannedBarcode, setScannedBarcode] = useState<string | undefined>(undefined);
  const [scannedProductToShow, setScannedProductToShow] = useState<Product | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('category');
  const [openAccordions, setOpenAccordions] = useState<string[]>([]);
  const [zoomedProduct, setZoomedProduct] = useState<Product | null>(null);
  const [locationEditProduct, setLocationEditProduct] = useState<Product | null>(null);
  const [editData, setEditData] = useState<{location: string, stock: number | string, dlc?: Date, aisle?: string, rack?: number, height?: number}>({location: "", stock: ""});
  const [isConfirmCloseOpen, setIsConfirmCloseOpen] = useState(false);
  const [quickAddState, setQuickAddState] = useState<AddToCartState | null>(null);
  const [deleteMode, setDeleteMode] = useState(false);
  const [standbyProduct, setStandbyProduct] = useState<Product | null>(null);
  const [visibleSearchCount, setVisibleSearchCount] = useState(SEARCH_RESULT_BATCH);
  const searchResultsContainerRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [inactiveSortOrder, setInactiveSortOrder] = useState<'asc' | 'desc'>('asc');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [isPriceTagGeneratorOpen, setIsPriceTagGeneratorOpen] = useState(false);

  useEffect(() => {
    // Auto-focus search input for scanner usage
    searchInputRef.current?.focus();
  }, []);

  const mainCategories = useMemo(() => categories.filter(c => !c.parentId), [categories]);
  const getSubCategories = useMemo(() => (parentId: string) => categories.filter(c => c.parentId === parentId), [categories]);
  
  const demandedQuantities = useMemo(() => {
    const map = new Map<string, { pack: number; unit: number }>();
    
    const relevantOrders = orders.filter(o =>
      (o.status === 'Panier' || o.status === 'En attente' || o.status === 'Validé') && !o.name
    );

    relevantOrders.forEach(order => {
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


  const productInsights = useMemo(() => {
    return products.reduce(
      (acc, product) => {
        if (product.stock <= 5) acc.lowStock += 1;
        if (product.dlc) {
          const daysRemaining = differenceInDays(parseISO(product.dlc), new Date());
          if (daysRemaining <= 30) {
            acc.expiring += 1;
          }
        }
        if (product.isStandby) acc.standby += 1;
        return acc;
      },
      {
        total: products.length,
        lowStock: 0,
        expiring: 0,
        standby: 0,
      }
    );
  }, [products]);

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchValue(e.target.value);
  };
  

  const productLastOrderDates = useMemo(() => {
    const lastOrderDates = new Map<string, string>();
    orders.forEach(order => {
        order.items.forEach(item => {
            const existingDate = lastOrderDates.get(item.productId);
            if (!existingDate || new Date(order.date) > new Date(existingDate)) {
                lastOrderDates.set(item.productId, order.date);
            }
        });
    });
    return lastOrderDates;
  }, [orders]);
  
  const topProducts = useMemo(() => {
    if (viewMode !== 'top') return [];

    const sales: { [productId: string]: number } = {};
    orders
      .filter(o => o.status === 'Livré')
      .forEach(o => {
        o.items.forEach(item => {
          const product = products.find(p => p.id === item.productId);
          if (!product) return;
          
          let quantityInUnits = item.deliveredQuantity ?? item.originalQuantity;
          if (product.isPack && !item.orderAsUnits) {
            quantityInUnits *= (product.packQuantity || 1);
          }
          
          sales[item.productId] = (sales[item.productId] || 0) + quantityInUnits;
        });
      });

    return Object.entries(sales)
      .sort(([, a], [, b]) => b - a)
      .map(([productId]) => products.find(p => p.id === productId))
      .filter((p): p is Product => !!p);
      
  }, [viewMode, orders, products]);

  const viewFilteredRecords = useMemo(() => {
    const activeProducts = products.filter(product => !product.isStandby);

    if (viewMode === 'shortage') {
      return activeProducts.filter(product => product.stock <= 5);
    }

    if (viewMode === 'dlc') {
      const filtered = activeProducts.filter(product => {
        if (!product.dlc || product.stock === 0) return false;
        const daysRemaining = differenceInDays(parseISO(product.dlc), new Date());
        return daysRemaining <= 30;
      });

      return filtered.sort(
        (a, b) =>
          differenceInDays(parseISO(a.dlc!), new Date()) -
          differenceInDays(parseISO(b.dlc!), new Date())
      );
    }

    if (viewMode === 'margin') {
      const filtered = activeProducts.filter(
        product => typeof product.margin === "number" && product.margin < 20
      );

      return filtered.sort(
        (a, b) => (a.margin ?? 0) - (b.margin ?? 0)
      );
    }

     if (viewMode === 'inactive') {
        const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
        const inactiveProducts = activeProducts.filter(product => {
            if (product.stock === 0) return false;
            const lastOrderDateStr = productLastOrderDates.get(product.id);
            if (!lastOrderDateStr) return true; // Never ordered
            return new Date(lastOrderDateStr) < twoWeeksAgo;
        });

        return inactiveProducts.sort((a, b) => {
            const dateA = productLastOrderDates.get(a.id);
            const dateB = productLastOrderDates.get(b.id);
            
            const timeA = dateA ? new Date(dateA).getTime() : 0;
            const timeB = dateB ? new Date(dateB).getTime() : 0;

            if (inactiveSortOrder === 'asc') {
                return timeA - timeB;
            } else {
                return timeB - timeA;
            }
        });
    }

      if (viewMode === 'standby') {
        return products
          .filter(product => product.isStandby)
          .sort((a, b) => a.name.localeCompare(b.name));
      }

    if (viewMode === 'top') {
      return topProducts;
    }
    
    if (viewMode === 'alerts') {
      // This view is handled by AlertsTab, so we return an empty array here to avoid rendering anything else.
      return [];
    }

    return activeProducts;
  }, [products, viewMode, productLastOrderDates, inactiveSortOrder, topProducts]);

  const filteredProducts = useMemo(() => {
    const trimmedSearch = deferredSearchTerm.trim();
    if (trimmedSearch.length < 3) {
      return viewFilteredRecords;
    }
  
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

    if (barcodeMatch) {
      return [barcodeMatch];
    }
  
    const normalizedSearch = normalizeString(trimmedSearch);
    const tokens = normalizedSearch.split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      return viewFilteredRecords;
    }
  
    // Perform name search on the currently selected view's products
    return viewFilteredRecords.filter(product => {
      const normalizedName = normalizeString(product.name);
      return tokens.every(token => normalizedName.includes(token));
    });
  }, [products, viewFilteredRecords, deferredSearchTerm]);


  const displaySearchTerm = debouncedSearchTerm.trim();
  const shouldUseSearchResults = Boolean(deferredSearchTerm && deferredSearchTerm.length >= 3);
  const hasMoreSearchResults = shouldUseSearchResults && visibleSearchCount < filteredProducts.length;
  const searchResultsToRender = shouldUseSearchResults
    ? filteredProducts.slice(0, visibleSearchCount)
    : filteredProducts;

  useEffect(() => {
    if (shouldUseSearchResults) {
      setVisibleSearchCount(SEARCH_RESULT_BATCH);
    }
  }, [shouldUseSearchResults, deferredSearchTerm, filteredProducts.length]);

  useEffect(() => {
    if (!shouldUseSearchResults || !hasMoreSearchResults) return;
    const sentinel = loadMoreRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(entries => {
      const [entry] = entries;
      if (entry?.isIntersecting) {
        setVisibleSearchCount(prev =>
          Math.min(filteredProducts.length, prev + SEARCH_RESULT_INCREMENT)
        );
      }
    }, {
      root: searchResultsContainerRef.current,
      rootMargin: "0px 0px 200px 0px",
    });

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [shouldUseSearchResults, hasMoreSearchResults, filteredProducts.length]);

  const handleEdit = (product: Product) => {
    setProductToEdit(product);
    setScannedBarcode(undefined);
    if (userRole === 'Magasin') {
      setIsBarcodeFormOpen(true);
    } else {
      setIsFormOpen(true);
    }
  };

  const handleAdd = () => {
    setProductToEdit(null);
    setScannedBarcode(undefined);
    setIsFormOpen(true);
  };
  
  const handleScan = (barcode: string) => {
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
    const existingProduct = products.find(p => productHasBarcode(p, barcode));
    if (existingProduct) {
        handleLocationEdit(existingProduct);
    } else {
      if (userRole === 'Patron') {
        setProductToEdit(null);
        setScannedBarcode(barcode);
        setIsFormOpen(true);
      }
    }
  }

  const handleSave = (productData: Omit<Product, 'id' | 'image'>, newImage?: string) => {
    if (productToEdit) {
        const updatedProduct = { ...productToEdit, ...productData };
        onUpdateProduct(updatedProduct, newImage);
    } else {
        onAddProduct(productData, newImage);
    }
    // Do not close form automatically
    setProductToEdit(null);
  };

  const selectedLocationForEdit = useMemo(() => locations.find(l => l.id === editData.location), [locations, editData.location]);

  const aislesForEdit = useMemo(() => {
      if (!selectedLocationForEdit?.aisleCount) return [];
      return Array.from({ length: selectedLocationForEdit.aisleCount }, (_, i) => String.fromCharCode(65 + i));
  }, [selectedLocationForEdit]);

  const racksForEdit = useMemo(() => {
      if (!selectedLocationForEdit?.rackCount) return [];
      return Array.from({ length: selectedLocationForEdit.rackCount }, (_, i) => i + 1);
  }, [selectedLocationForEdit]);

  const heightsForEdit = useMemo(() => {
      if (!selectedLocationForEdit?.heightCount) return [];
      return Array.from({ length: selectedLocationForEdit.heightCount }, (_, i) => i + 1);
  }, [selectedLocationForEdit]);


  const handleLocationEdit = (product: Product) => {
    setLocationEditProduct(product);
    setEditData({
        location: product.locationId || "",
        stock: product.stock,
        dlc: product.dlc ? parseISO(product.dlc) : undefined,
        aisle: product.aisle,
        rack: product.rack,
        height: product.height
    });
  }

  const handleLocationSave = () => {
    if(locationEditProduct) {
        onUpdateProductDetails(locationEditProduct.id, {
            locationId: editData.location,
            stock: Number(editData.stock),
            dlc: editData.dlc?.toISOString(),
            aisle: editData.aisle,
            rack: editData.rack,
            height: editData.height,
        });
        setLocationEditProduct(null);
    }
  }
  
   const handleLocationEditOpenChange = (open: boolean) => {
    if (!open) {
      const isDirty = locationEditProduct && (
        editData.location !== (locationEditProduct.locationId || "") ||
        Number(editData.stock) !== locationEditProduct.stock ||
        (editData.dlc?.toISOString().split('T')[0] !== (locationEditProduct.dlc ? new Date(locationEditProduct.dlc).toISOString().split('T')[0] : undefined)) ||
        (editData.aisle ?? undefined) !== (locationEditProduct.aisle ?? undefined) ||
        (editData.rack ?? undefined) !== (locationEditProduct.rack ?? undefined) ||
        (editData.height ?? undefined) !== (locationEditProduct.height ?? undefined)
      );
      if (isDirty) {
        setIsConfirmCloseOpen(true);
      } else {
        setLocationEditProduct(null);
      }
    }
  };

  const confirmClose = () => {
    setLocationEditProduct(null);
    setIsConfirmCloseOpen(false);
  };


  const getProductsForSubCategory = (subCategoryName: string) => {
    return filteredProducts.filter(p => p.subCategory === subCategoryName);
  }

  const getProductsForSupplier = (supplierId: string) => {
    return filteredProducts.filter(p => p.supplierId === supplierId);
  }
  
  const canModify = userRole === 'Patron';
  const canModifyStock = userRole === 'Patron' || userRole === 'Magasin' || userRole === 'Dépôt';
  const canQuickAdd = userRole === 'Magasin' || userRole === 'Caucri';

  const getDlcBadgeClass = (dlc: string): string => {
    const dlcDate = parseISO(dlc);
    if (isPast(dlcDate)) return "bg-red-500 text-white";
    const daysRemaining = differenceInDays(dlcDate, new Date());
    if (daysRemaining <= 7) return "bg-yellow-400 text-black";
    return "";
  }

  const handleOpenEditForm = (product: Product) => {
    setZoomedProduct(null);
    handleEdit(product);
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
        const isChangingUnits = orderAsUnits !== undefined && prevState?.orderAsUnits !== orderAsUnits;
        const newState = {
            productId,
            quantity: quantity,
            orderAsUnits: orderAsUnits !== undefined ? orderAsUnits : (prevState?.orderAsUnits ?? !product.isPack)
        };

        if (isChangingUnits) {
            const cartOrders = orders.filter(o => o.status === 'Panier' && !o.name);
            let newInitialQty: number | string = 1;

            if (cartOrders.length > 0) {
                const targetOrder = cartOrders[0];
                const existingItem = targetOrder.items.find(item => item.productId === productId && item.orderAsUnits === newState.orderAsUnits);
                if (existingItem) {
                    newInitialQty = existingItem.originalQuantity;
                }
            }
             newState.quantity = newInitialQty;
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
    }
  };

  const handleOpenQuickAdd = (product: Product, orderAsUnitsOverride?: boolean) => {
    const defaultOrderAsUnits = orderAsUnitsOverride ?? (!product.isPack ? true : false);
    const cartEntry = demandedQuantities.get(product.id);
    const existingQuantity = defaultOrderAsUnits ? cartEntry?.unit : cartEntry?.pack;
    setQuickAddState({ productId: product.id, quantity: existingQuantity ?? 0, orderAsUnits: defaultOrderAsUnits });
  };
  
  const handleStandbyRequest = (product: Product) => {
    setStandbyProduct(product);
  };

  const closeStandbyDialog = () => {
    setStandbyProduct(null);
  };

  const handleConfirmStandby = () => {
    if (!standbyProduct) return;
    onToggleStandby(standbyProduct.id, !standbyProduct.isStandby);
    closeStandbyDialog();
    setLocationEditProduct(null);
  };


  const renderProductItem = (product: Product) => {
      const margin = product.margin;
      const isQuickAdding = quickAddState?.productId === product.id;
      const stockValue = product.isPack ? product.stock.toFixed(2) : product.stock;
      const cartEntry = demandedQuantities.get(product.id);
      const packQty = cartEntry?.pack ?? 0;
      const unitQty = cartEntry?.unit ?? 0;
      const cardClasses = `flex flex-col gap-2 p-2 rounded-md transition-colors border ${product.isStandby ? 'bg-amber-50/60 border-amber-300 opacity-80' : 'bg-background'}`;
      const lastOrderDate = productLastOrderDates.get(product.id);

      return (
          <div key={product.id} className={cardClasses}>
             <div className="flex items-center gap-4">
                 <div className="relative group cursor-pointer flex-shrink-0" onClick={() => setZoomedProduct(product)}>
                    <Image 
                        src={product.image}
                        alt={product.name}
                        width={48}
                        height={48}
                        className="rounded-md object-cover aspect-square"
                        data-ai-hint="grocery product"
                    />
                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                        <ZoomIn className="h-5 w-5 text-white"/>
                    </div>
                 </div>
                  <div className="flex-grow">
                       <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-semibold">{product.name.toUpperCase()}</p>
                          {product.isStandby && (
                            <Badge variant="outline" className="text-amber-600 border-amber-300">
                              Stand-by
                            </Badge>
                          )}
                       </div>
                       <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant={product.stock > 0 ? "secondary" : "destructive"}>
                           Stock: {stockValue} {product.isPack ? 'packs' : ''}
                        </Badge>
                        {product.dlc && (
                             <Badge variant="outline" className={getDlcBadgeClass(product.dlc)}>
                                DLC: {format(parseISO(product.dlc), 'dd/MM/yyyy')}
                                {viewMode === 'dlc' && ` (${differenceInDays(parseISO(product.dlc), new Date())}j)`}
                            </Badge>
                        )}
                        {viewMode === 'margin' && margin !== undefined && (
                            <Badge variant="outline" className={margin < 20 ? 'text-red-500 border-red-500' : ''}>
                               Marge: {margin.toFixed(2)}%
                            </Badge>
                        )}
                        {viewMode === 'inactive' && (
                            <Badge variant="outline">
                                {lastOrderDate 
                                    ? `Dern. cmd: il y a ${formatDistanceToNow(parseISO(lastOrderDate), { addSuffix: false, locale: fr })}`
                                    : 'Jamais commandé'
                                }
                            </Badge>
                        )}
                        {(packQty > 0 || unitQty > 0) && (
                          <div className="flex items-center gap-2 flex-wrap">
                            {packQty > 0 && (
                              <Badge variant="outline" className="border-emerald-300 text-emerald-700">
                                Packs demandés: {packQty}
                              </Badge>
                            )}
                            {unitQty > 0 && (
                              <Badge variant="outline" className="border-sky-300 text-sky-700">
                                Unités demandées: {unitQty}
                              </Badge>
                            )}
                          </div>
                        )}
                      </div>
                 </div>
                 <div className="flex gap-2">
                    {deleteMode && canModify ? (
                      <AlertDialog>
                          <AlertDialogTrigger asChild>
                              <Button variant="destructive" size="icon">
                                  <Trash2 className="h-4 w-4" />
                              </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                              <AlertDialogHeader>
                                  <AlertDialogTitle>Supprimer "{product.name.toUpperCase()}"?</AlertDialogTitle>
                                  <AlertDialogDescription>
                                      Cette action est irréversible.
                                  </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                  <AlertDialogCancel>Annuler</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => onDeleteProduct(product.id)}>
                                      Supprimer
                                  </AlertDialogAction>
                              </AlertDialogFooter>
                          </AlertDialogContent>
                      </AlertDialog>
                    ) : (
                      <>
                        {canQuickAdd && (
                          <>
                            <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handleOpenQuickAdd(product)}>
                              <Plus className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                        {canModifyStock && (
                          <Button variant="outline" size="icon" onClick={() => handleLocationEdit(product)}>
                              <Archive className="h-4 w-4" />
                          </Button>
                        )}
                        {canModify && viewMode === 'standby' && (
                          <Button variant="outline" size="sm" onClick={() => handleStandbyRequest(product)}>
                            <PlayCircle className="mr-2 h-4 w-4" /> Réactiver
                          </Button>
                        )}
                        {canModify && (
                          <>
                            <Button variant="outline" size="icon" onClick={() => handleOpenEditForm(product)}>
                                <Pencil className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </>
                    )}
                 </div>
             </div>
              {isQuickAdding && (
                  <div className="flex items-center gap-1 pt-2 border-t">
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
  }

  const categoryView = useMemo(() => {
    return mainCategories.map(category => {
      const subCats = getSubCategories(category.id);
      const subCatsWithProducts = subCats.filter(sc => getProductsForSubCategory(sc.name).length > 0);
      
      if (subCatsWithProducts.length === 0) return null;
      
      return (
        <AccordionItem value={category.id} key={category.id} className="border rounded-md px-4 bg-card">
          <AccordionTrigger className="text-lg font-semibold hover:no-underline">{category.name.toUpperCase()}</AccordionTrigger>
          <AccordionContent>
            <Accordion type="multiple" className="w-full space-y-1">
              {subCatsWithProducts.map(subCategory => {
                const productsInSubCat = getProductsForSubCategory(subCategory.name);
                return (
                  <AccordionItem value={subCategory.id} key={subCategory.id} className="border-t">
                    <AccordionTrigger className="pl-4">{subCategory.name.toUpperCase()}</AccordionTrigger>
                    <AccordionContent className="pl-8 pt-4 space-y-2">
                        {productsInSubCat.map(renderProductItem)}
                    </AccordionContent>
                  </AccordionItem>
                )
              })}
            </Accordion>
          </AccordionContent>
        </AccordionItem>
      )
    }).filter(Boolean);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainCategories, getSubCategories, filteredProducts, userRole, viewMode, quickAddState, deleteMode, demandedQuantities, productLastOrderDates, parentDemandedQuantities]);

  const supplierView = useMemo(() => {
    const suppliersWithProducts = suppliers.filter(s => getProductsForSupplier(s.id).length > 0);
    return suppliersWithProducts.map(supplier => {
        const productsFromSupplier = getProductsForSupplier(supplier.id);
        return (
            <AccordionItem value={supplier.id} key={supplier.id} className="border rounded-md px-4 bg-card">
                <AccordionTrigger className="text-lg font-semibold hover:no-underline">{supplier.name.toUpperCase()}</AccordionTrigger>
                <AccordionContent className="pt-4 space-y-2">
                    {productsFromSupplier.map(renderProductItem)}
                </AccordionContent>
            </AccordionItem>
        )
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suppliers, filteredProducts, userRole, viewMode, quickAddState, deleteMode, demandedQuantities, productLastOrderDates, parentDemandedQuantities]);
  
  const renderView = () => {
    if (viewMode === 'alerts') {
      return <AlertsTab 
          stockAlerts={stockAlerts}
          products={products}
          onSave={onSaveStockAlert}
          onResolve={onResolveStockAlert}
          onDelete={onDeleteStockAlert}
        />;
    }
      
    if(shouldUseSearchResults) {
        return (
         <div className="space-y-4 pt-6">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-xl font-semibold">Résultats de la recherche</h2>
              <span className="text-sm text-muted-foreground">
                {searchResultsToRender.length} / {filteredProducts.length} produits
              </span>
            </div>
            <div
              ref={searchResultsContainerRef}
              className="max-h-[70vh] overflow-y-auto space-y-2 pr-1"
            >
              {searchResultsToRender.length > 0 ? (
                <>
                  {searchResultsToRender.map(renderProductItem)}
                  {hasMoreSearchResults && (
                    <div
                      ref={loadMoreRef}
                      className="py-6 text-center text-sm text-muted-foreground"
                    >
                      Chargement...
                    </div>
                  )}
                </>
              ) : (
                <p className="text-muted-foreground">
                  Aucun produit trouvé pour "{displaySearchTerm}".
                </p>
              )}
            </div>
        </div>
      )
  }

    const specialFilteredProducts = viewFilteredRecords;
    if(['shortage', 'dlc', 'margin', 'inactive', 'standby', 'top'].includes(viewMode)) {
         return (
            <div className="space-y-2 pt-6">
              {specialFilteredProducts.length > 0 ? (
                  specialFilteredProducts.map(renderProductItem)
              ) : <p className="text-muted-foreground text-center py-10">Aucun produit ne correspond à ce filtre.</p>}
          </div>
         )
    }

    if(viewMode === 'category') {
        return (
          <Accordion type="multiple" className="w-full space-y-2 pt-6" value={openAccordions} onValueChange={setOpenAccordions}>
              {categoryView}
          </Accordion>
        )
    }

      if(viewMode === 'supplier') {
          return (
            <Accordion type="multiple" className="w-full space-y-2 pt-6" value={openAccordions} onValueChange={setOpenAccordions}>
                {supplierView}
            </Accordion>
          )
      }
  }

  const statHighlights = [
    {
      label: "Total produits",
      value: productInsights.total,
      subLabel: "Utilisez les onglets ci-dessous pour changer de perspective rapidement.",
      icon: Package,
      accent: "text-primary",
    },
    {
      label: "Ruptures potentielles",
      value: productInsights.lowStock,
      subLabel: "Stock <= 5",
      icon: PackageX,
      accent: "text-amber-600",
    },
    {
      label: "DLC < 30 jours",
      value: productInsights.expiring,
      subLabel: "Controle prioritaire",
      icon: CalendarClock,
      accent: "text-rose-500",
    },
    {
      label: "Stand-by",
      value: productInsights.standby,
      subLabel: "Masques du flux",
      icon: PauseCircle,
      accent: "text-muted-foreground",
    },
  ];



  return (
    <div className="space-y-6">
      <Card className="bg-gradient-to-br from-primary/10 via-primary/5 to-background border-primary/20 shadow-sm">
        <CardContent className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between p-6">
          <div className="flex-grow space-y-2">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-primary/70" />
              <Input
                ref={searchInputRef}
                type="search"
                placeholder="Rechercher (3+ caractères)..."
                className="h-12 w-full pl-12 pr-12 text-base bg-background/70 border-none shadow-inner focus-visible:ring-primary/40"
                value={searchValue}
                onChange={handleSearchChange}
              />
              {searchValue && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-3 top-1/2 -translate-y-1/2 h-7 w-7 text-muted-foreground hover:text-primary"
                  onClick={() => setSearchValue("")}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
          <TooltipProvider delayDuration={200}>
            <div className="flex flex-wrap items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    className="h-11 w-11 rounded-full bg-white/70 text-primary shadow-sm hover:bg-white"
                    onClick={() => setIsScannerOpen(true)}
                  >
                    <ScanLine className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Scanner un produit</TooltipContent>
              </Tooltip>
              {canModify && (
                <>
                  <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            variant="outline"
                            className="h-11 px-5"
                            onClick={() => setIsPriceTagGeneratorOpen(true)}
                        >
                            <Sparkles className="mr-2 h-4 w-4" /> Vignettes
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>Générer des vignettes de prix</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant={deleteMode ? "destructive" : "outline"}
                        size="icon"
                        className="h-11 w-11"
                        onClick={() => setDeleteMode(!deleteMode)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Mode suppression</TooltipContent>
                  </Tooltip>
                  <Button
                    className="h-11 px-5 bg-primary text-primary-foreground shadow-lg hover:bg-primary/90"
                    onClick={handleAdd}
                  >
                    <Plus className="mr-2 h-4 w-4" /> Nouveau produit
                  </Button>
                </>
              )}
            </div>
          </TooltipProvider>
        </CardContent>
      </Card>
        
    <Tabs value={viewMode} onValueChange={(value) => setViewMode(value as ViewMode)}>
        <div className="flex justify-between items-center">
            <TabsList>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <TabsTrigger value="category" className="data-[state=active]:bg-primary/20"><ListTree className="h-4 w-4 md:mr-2"/> <span className="hidden md:inline">Catégorie</span></TabsTrigger>
                  </TooltipTrigger>
                  <TooltipContent className="md:hidden"><p>Catégorie</p></TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <TabsTrigger value="supplier" className="data-[state=active]:bg-primary/20"><Users className="h-4 w-4 md:mr-2"/><span className="hidden md:inline">Fournisseur</span></TabsTrigger>
                  </TooltipTrigger>
                   <TooltipContent className="md:hidden"><p>Fournisseur</p></TooltipContent>
                </Tooltip>
                 <Tooltip>
                  <TooltipTrigger asChild>
                    <TabsTrigger value="alerts" className="data-[state=active]:bg-primary/20 relative"><AlertTriangle className="h-4 w-4 md:mr-2"/><span className="hidden md:inline">Alertes</span>
                     {receptions.some(r => r.status === 'Alerte') && (
                       <span className="absolute -top-1 -right-1 flex h-3 w-3">
                         <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                         <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                       </span>
                     )}
                    </TabsTrigger>
                  </TooltipTrigger>
                   <TooltipContent className="md:hidden"><p>Alertes</p></TooltipContent>
                </Tooltip>
                {userRole === 'Patron' && 
                  <>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <TabsTrigger value="shortage" className="data-[state=active]:bg-primary/20"><PackageX className="h-4 w-4 md:mr-2"/><span className="hidden md:inline">Rupture</span></TabsTrigger>
                      </TooltipTrigger>
                      <TooltipContent className="md:hidden"><p>Rupture</p></TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <TabsTrigger value="dlc" className="data-[state=active]:bg-primary/20"><CalendarClock className="h-4 w-4 md:mr-2"/><span className="hidden md:inline">DLC</span></TabsTrigger>
                      </TooltipTrigger>
                      <TooltipContent className="md:hidden"><p>DLC</p></TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <TabsTrigger value="margin" className="data-[state=active]:bg-primary/20"><BadgePercent className="h-4 w-4 md:mr-2"/><span className="hidden md:inline">Marge</span></TabsTrigger>
                      </TooltipTrigger>
                      <TooltipContent className="md:hidden"><p>Marge</p></TooltipContent>
                    </Tooltip>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <TabsTrigger value="inactive" className="data-[state=active]:bg-primary/20"><Hourglass className="h-4 w-4 md:mr-2"/><span className="hidden md:inline">Inactifs</span></TabsTrigger>
                        </TooltipTrigger>
                        <TooltipContent className="md:hidden"><p>Inactifs</p></TooltipContent>
                    </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <TabsTrigger value="standby" className="data-[state=active]:bg-primary/20"><PauseCircle className="h-4 w-4 md:mr-2"/><span className="hidden md:inline">Stand-by</span></TabsTrigger>
                        </TooltipTrigger>
                        <TooltipContent className="md:hidden"><p>Stand-by</p></TooltipContent>
                      </Tooltip>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <TabsTrigger value="top" className="data-[state=active]:bg-primary/20"><TrendingUp className="h-4 w-4 md:mr-2"/><span className="hidden md:inline">Top Ventes</span></TabsTrigger>
                        </TooltipTrigger>
                        <TooltipContent className="md:hidden"><p>Top Ventes</p></TooltipContent>
                    </Tooltip>
                  </>
                }
              </TooltipProvider>
            </TabsList>
            {viewMode === 'inactive' && (
                <Button variant="outline" size="sm" onClick={() => setInactiveSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}>
                    {inactiveSortOrder === 'asc' ? <ArrowUp className="mr-2 h-4 w-4" /> : <ArrowDown className="mr-2 h-4 w-4" />}
                    Tri: {inactiveSortOrder === 'asc' ? 'Ancien' : 'Récent'}
                </Button>
            )}
        </div>
        {renderView()}
    </Tabs>

     <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {statHighlights.map(({ label, value, subLabel, icon: Icon, accent }) => (
          <Card key={label} className="border-muted bg-card/80 backdrop-blur">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
              <Icon className={`h-4 w-4 ${accent}`} />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-semibold">{value}</div>
              <p className="text-xs text-muted-foreground">{subLabel}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <ProductForm 
        isOpen={isFormOpen} 
        setIsOpen={setIsFormOpen}
        productToEdit={productToEdit} 
        onSave={handleSave} 
        onDelete={onDeleteProduct}
        barcode={scannedBarcode}
        categories={categories}
        locations={locations}
        suppliers={suppliers}
        rayons={rayons}
        allProducts={products}
      />
      <BarcodeEditForm
        isOpen={isBarcodeFormOpen}
        setIsOpen={setIsBarcodeFormOpen}
        productToEdit={productToEdit}
        onSave={handleSave}
      />

      <Dialog open={isScannerOpen} onOpenChange={setIsScannerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Scanner un produit</DialogTitle>
          </DialogHeader>
          <BarcodeScanner onScan={handleScan} />
        </DialogContent>
      </Dialog>
      
      <Dialog open={!!scannedProductToShow} onOpenChange={() => setScannedProductToShow(null)}>
        <DialogContent>
            {scannedProductToShow && (
              <>
              <DialogHeader>
                <DialogTitle>{scannedProductToShow.name.toUpperCase()}</DialogTitle>
                <DialogDescription>{scannedProductToShow.category} {scannedProductToShow.subCategory && `> ${scannedProductToShow.subCategory}`}</DialogDescription>
              </DialogHeader>
                <div className="flex flex-col gap-4">
                  <div className="flex items-center gap-4 p-2 rounded-md transition-colors bg-background">
                      <Image 
                          src={scannedProductToShow.image}
                          alt={scannedProductToShow.name}
                          width={64}
                          height={64}
                          className="rounded-md object-cover aspect-square"
                          data-ai-hint="grocery product"
                      />
                      <div className="flex-grow space-y-1">
                          <Badge variant={scannedProductToShow.stock > 0 ? "secondary" : "destructive"}>
                            Stock: {scannedProductToShow.stock}
                          </Badge>
                          <p className="text-sm text-muted-foreground flex items-center gap-2">
                             <Warehouse className="h-4 w-4"/> {locations.find(l => l.id === scannedProductToShow.locationId)?.name || 'Non défini'}
                          </p>
                           <p className="text-sm text-muted-foreground flex items-center gap-2">
                             <Users className="h-4 w-4"/> {suppliers.find(s => s.id === scannedProductToShow.supplierId)?.name || 'Non défini'}
                          </p>
                      </div>
                  </div>
                </div>
              </>
            )}
        </DialogContent>
      </Dialog>
      
      <ProductDetailDialog
        product={zoomedProduct}
        locations={locations}
        suppliers={suppliers}
        onOpenChange={() => setZoomedProduct(null)}
        onEdit={handleOpenEditForm}
        onDemand={onDemandProduct}
        demandedQuantity={parentDemandedQuantities.get(zoomedProduct?.id || '')}
      />
      
      <Dialog open={!!locationEditProduct} onOpenChange={handleLocationEditOpenChange}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Gérer {locationEditProduct?.name.toUpperCase()}</DialogTitle>
            </DialogHeader>
            <div className="py-4 space-y-4">
                 <div>
                    <Label>Localisation</Label>
                    <Select onValueChange={(value) => setEditData(d => ({...d, location: value, aisle: '', rack: undefined, height: undefined}))} value={editData.location}>
                        <SelectTrigger>
                            <SelectValue placeholder="Choisir une nouvelle localisation" />
                        </SelectTrigger>
                        <SelectContent>
                            {locations.map((loc) => (
                                <SelectItem key={loc.id} value={loc.id}>
                                    {loc.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                 </div>
                  {editData.location && (
                    <div className="grid grid-cols-3 gap-2">
                        {aislesForEdit.length > 0 && (
                            <div>
                                <Label>Allée</Label>
                                <Select onValueChange={(v) => setEditData(d => ({ ...d, aisle: v }))} value={editData.aisle ?? ""}>
                                    <SelectTrigger><SelectValue placeholder="-" /></SelectTrigger>
                                    <SelectContent>{aislesForEdit.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
                                </Select>
                            </div>
                        )}
                        {racksForEdit.length > 0 && (
                             <div>
                                <Label>Rack</Label>
                                <Select onValueChange={(v) => setEditData(d => ({ ...d, rack: parseInt(v) }))} value={editData.rack?.toString() ?? ""}>
                                    <SelectTrigger><SelectValue placeholder="-" /></SelectTrigger>
                                    <SelectContent>{racksForEdit.map(r => <SelectItem key={r} value={r.toString()}>{r}</SelectItem>)}</SelectContent>
                                </Select>
                            </div>
                        )}
                         {heightsForEdit.length > 0 && (
                             <div>
                                <Label>Hauteur</Label>
                                <Select onValueChange={(v) => setEditData(d => ({ ...d, height: parseInt(v) }))} value={editData.height?.toString() ?? ""}>
                                    <SelectTrigger><SelectValue placeholder="-" /></SelectTrigger>
                                    <SelectContent>{heightsForEdit.map(h => <SelectItem key={h} value={h.toString()}>{h < 10 ? '0' + h : h}</SelectItem>)}</SelectContent>
                                </Select>
                            </div>
                        )}
                    </div>
                 )}
                 <div>
                    <Label>Stock</Label>
                    <Input type="number" step="any" value={editData.stock} onChange={(e) => setEditData(d => ({...d, stock: e.target.value}))}/>
                 </div>
                 <div>
                    <Label>DLC</Label>
                    <DlcPicker value={editData.dlc} onChange={(date) => setEditData(d => ({...d, dlc: date}))} disabled={false} />
                 </div>
            </div>
            <DialogFooter className="justify-between">
                <div>
                  {canModify && locationEditProduct && (
                      <Button
                        variant={locationEditProduct.isStandby ? "secondary" : "outline"}
                        onClick={() => handleStandbyRequest(locationEditProduct)}
                        className={locationEditProduct.isStandby ? "text-emerald-700" : ""}
                      >
                        {locationEditProduct.isStandby ? <PlayCircle className="mr-2" /> : <PauseCircle className="mr-2" />}
                        {locationEditProduct.isStandby ? "Réactiver" : "Stand-by"}
                      </Button>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setLocationEditProduct(null)}>Annuler</Button>
                  <Button onClick={handleLocationSave}>Sauvegarder</Button>
                </div>
            </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!standbyProduct} onOpenChange={(open) => { if (!open) closeStandbyDialog(); }}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>{standbyProduct?.isStandby ? "Réactiver le produit" : "Mettre le produit en stand-by"}</AlertDialogTitle>
                <AlertDialogDescription>
                    {standbyProduct?.isStandby
                        ? "Le produit redeviendra visible pour les commandes et réceptions."
                        : "Le produit restera dans la base mais sera masqué lors des recherches de commande/réception."}
                    <br /><br />
                    Êtes-vous sûr de vouloir continuer ?
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel onClick={closeStandbyDialog}>Annuler</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleConfirmStandby}
                >
                  {standbyProduct?.isStandby ? "Réactiver" : "Confirmer"}
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={isConfirmCloseOpen} onOpenChange={setIsConfirmCloseOpen}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
                <AlertDialogDescription>
                    Vous avez des modifications non sauvegardées qui seront perdues.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Rester</AlertDialogCancel>
                <AlertDialogAction onClick={confirmClose}>Fermer quand même</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <PriceTagGenerator
        isOpen={isPriceTagGeneratorOpen}
        onOpenChange={setIsPriceTagGeneratorOpen}
        products={products}
      />
    </div>
  );
}
