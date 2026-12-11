
"use client";

import { useState, useMemo, useEffect, useRef, useDeferredValue } from "react";
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import type { Order, Product, Category, Location, Supplier, Rayon, ViewMode, Reception, StockAlert, AppSettings, ProductStats, ProductInput } from "@/lib/types";
import { findProductByBarcode } from "@/lib/barcode";
import { useAuth } from "@/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Plus, Search, ScanLine, Pencil, Warehouse, Users, ListTree, PackageX, Archive, CalendarClock, ZoomIn, Package, X, BadgePercent, Minus, Check, Trash2, PauseCircle, PlayCircle, Hourglass, ArrowUp, ArrowDown, TrendingUp,  AlertTriangle, Sparkles, MoreHorizontal, MapPin } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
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
import { Tabs,  TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDistanceToNow, differenceInDays, parseISO, format, isPast } from 'date-fns';
import { fr } from 'date-fns/locale';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Label } from "../ui/label";
import {  normalizeString } from "@/lib/utils";
import { nearestDlc } from "@/lib/lots";
import LotManager from "./LotManager";
import MoveProductDialog from "./MoveProductDialog";
import { useOptionalData } from "@/contexts/DataContext";
import { useDebounce } from "@/hooks/use-debounce";
import ProductDetailDialog from './ProductDetailDialog';
import { useToast } from "@/hooks/use-toast";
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
  settings: AppSettings;
  productStats: ProductStats;
  onAddProduct: (product: ProductInput, newImage?: string) => void;
  onUpdateProduct: (product: Product, newImage?: string, includeStock?: boolean) => void;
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


type ShortageSort =
  | 'stock-asc' | 'stock-desc' | 'name-asc' | 'name-desc' | 'supplier' | 'category' | 'location'
  | 'sales-desc' | 'last-order-recent' | 'last-order-old' | 'purchase-desc' | 'selling-desc' | 'margin-asc';

/** Tris proposés dans la vue « Ruptures ». */
const SHORTAGE_SORTS: [ShortageSort, string][] = [
  ['stock-asc', "Stock : le plus bas d'abord"],
  ['stock-desc', "Stock : le plus haut d'abord"],
  ['name-asc', "Nom : A → Z"],
  ['name-desc', "Nom : Z → A"],
  ['supplier', "Par fournisseur"],
  ['category', "Par catégorie"],
  ['location', "Par emplacement"],
  ['sales-desc', "Les plus vendus d'abord"],
  ['last-order-recent', "Commandés récemment d'abord"],
  ['last-order-old', "Commandés il y a longtemps d'abord"],
  ['purchase-desc', "Prix d'achat : le plus cher d'abord"],
  ['selling-desc', "Prix de vente : le plus cher d'abord"],
  ['margin-asc', "Marge : la plus faible d'abord"],
];

export default function ProductList({
  products,
  orders,
  categories,
  locations,
  suppliers,
  rayons,
  receptions,
  stockAlerts,
  settings,
  productStats,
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
  const [moveOpen, setMoveOpen] = useState(false);
  // Lien de notification « ?product=… » (retour en stock, changement de prix) : ouvre la fiche du produit.
  const searchParams = useSearchParams();
  const router = useRouter();
  const productParam = searchParams.get("product");
  useEffect(() => {
    if (!productParam) return;
    const linked = products.find((p) => p.id === productParam);
    if (!linked) return;
    setZoomedProduct(linked);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("product");
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [productParam, products, searchParams, router]);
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
  const [shortageSort, setShortageSort] = useState<ShortageSort>('stock-asc');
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


  const { lowStockThreshold, dlcWarningDays, dlcCriticalDays, lowMarginThreshold, inactiveAfterDays } = settings;

  const productInsights = useMemo(() => {
    const now = new Date();
    return products.reduce(
      (acc, product) => {
        if (product.isStandby) {
          acc.standby += 1;
          return acc;
        }
        if (product.stock <= lowStockThreshold) acc.lowStock += 1;
        const dlc = nearestDlc(product);
        if (dlc && product.stock > 0 && differenceInDays(parseISO(dlc), now) <= dlcWarningDays) acc.expiring += 1;
        return acc;
      },
      { total: products.length, lowStock: 0, expiring: 0, standby: 0 }
    );
  }, [products, lowStockThreshold, dlcWarningDays]);

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchValue(e.target.value);
  };
  

  // Statistiques calculées côté serveur, commandes archivées comprises.
  const productLastOrderDates = useMemo(() => new Map(Object.entries(productStats.lastOrderDates)), [productStats]);

  const productsById = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);

  const topProducts = useMemo(() => {
    if (viewMode !== 'top') return [];
    return Object.entries(productStats.deliveredUnits)
      .sort(([, a], [, b]) => b - a)
      .map(([productId]) => productsById.get(productId))
      .filter((p): p is Product => !!p);
  }, [viewMode, productStats, productsById]);

  const viewFilteredRecords = useMemo(() => {
    const activeProducts = products.filter(product => !product.isStandby);

    if (viewMode === 'shortage') {
      const supplierName = new Map(suppliers.map(s => [s.id, s.name]));
      const locationName = new Map(locations.map(l => [l.id, l.name]));
      const text = (v?: string) => (v ?? '￿').toLocaleLowerCase('fr');
      const sold = (p: Product) => productStats.deliveredUnits[p.id] ?? 0;
      const lastOrder = (p: Product) => productLastOrderDates.get(p.id) ?? '';
      const compare: Record<ShortageSort, (a: Product, b: Product) => number> = {
        'stock-asc': (a, b) => a.stock - b.stock,
        'stock-desc': (a, b) => b.stock - a.stock,
        'name-asc': (a, b) => a.name.localeCompare(b.name, 'fr'),
        'name-desc': (a, b) => b.name.localeCompare(a.name, 'fr'),
        supplier: (a, b) => text(supplierName.get(a.supplierId ?? '')).localeCompare(text(supplierName.get(b.supplierId ?? ''))) || a.stock - b.stock,
        category: (a, b) => text(a.category).localeCompare(text(b.category)) || text(a.subCategory).localeCompare(text(b.subCategory)) || a.stock - b.stock,
        location: (a, b) => text(locationName.get(a.locationId ?? '')).localeCompare(text(locationName.get(b.locationId ?? ''))) || (a.aisle ?? '').localeCompare(b.aisle ?? '') || (a.rack ?? 0) - (b.rack ?? 0),
        'sales-desc': (a, b) => sold(b) - sold(a),
        'last-order-recent': (a, b) => lastOrder(b).localeCompare(lastOrder(a)),
        'last-order-old': (a, b) => (lastOrder(a) || '9999').localeCompare(lastOrder(b) || '9999'),
        'purchase-desc': (a, b) => (b.purchasePrice ?? -1) - (a.purchasePrice ?? -1),
        'selling-desc': (a, b) => (b.sellingPrice ?? -1) - (a.sellingPrice ?? -1),
        'margin-asc': (a, b) => (a.margin ?? 999) - (b.margin ?? 999),
      };
      return activeProducts.filter(product => product.stock <= lowStockThreshold).sort(compare[shortageSort]);
    }

    if (viewMode === 'dlc') {
      // Avec plusieurs lots, c'est la DLC la plus proche qui compte.
      const filtered = activeProducts.filter(product => {
        const dlc = nearestDlc(product);
        if (!dlc || product.stock <= 0) return false;
        return differenceInDays(parseISO(dlc), new Date()) <= dlcWarningDays;
      });

      return filtered.sort((a, b) => nearestDlc(a)!.localeCompare(nearestDlc(b)!));
    }

    if (viewMode === 'margin') {
      const filtered = activeProducts.filter(
        product => typeof product.margin === "number" && product.margin < lowMarginThreshold
      );

      return filtered.sort(
        (a, b) => (a.margin ?? 0) - (b.margin ?? 0)
      );
    }

     if (viewMode === 'inactive') {
        const twoWeeksAgo = new Date(Date.now() - inactiveAfterDays * 24 * 60 * 60 * 1000);
        const inactiveProducts = activeProducts.filter(product => {
            if (product.stock <= 0) return false;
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
  }, [products, viewMode, productLastOrderDates, inactiveSortOrder, shortageSort, suppliers, locations, productStats, topProducts, lowStockThreshold, dlcWarningDays, lowMarginThreshold, inactiveAfterDays]);

  const filteredProducts = useMemo(() => {
    const trimmedSearch = deferredSearchTerm.trim();
    if (trimmedSearch.length < 2) {
      return viewFilteredRecords;
    }

    const barcodeMatch = findProductByBarcode(products, trimmedSearch);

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
  const shouldUseSearchResults = Boolean(deferredSearchTerm && deferredSearchTerm.trim().length >= 2);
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
    const existingProduct = findProductByBarcode(products, barcode);
    if (existingProduct) {
        handleLocationEdit(existingProduct);
    } else if (userRole === 'Patron') {
        setProductToEdit(null);
        setScannedBarcode(barcode);
        setIsFormOpen(true);
    } else {
        toast({ variant: "destructive", title: "Produit inconnu", description: `Aucun produit ne correspond au code ${barcode}.` });
    }
  }

  const handleSave = (productData: ProductInput, newImage?: string) => {
    if (productToEdit) {
        const updatedProduct = { ...productToEdit, ...productData } as Product;
        onUpdateProduct(updatedProduct, newImage, 'stock' in productData);
    } else {
        onAddProduct(productData, newImage);
    }
    // Do not close form automatically
    setProductToEdit(null);
  };

  const dataContext = useOptionalData();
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
        const newStock = Number(editData.stock);
        // Le stock n'est envoyé que s'il a été modifié : pas d'écrasement d'une valeur mise à jour entre-temps.
        onUpdateProductDetails(locationEditProduct.id, {
            locationId: editData.location || undefined,
            ...(newStock !== locationEditProduct.stock && !isNaN(newStock) ? { stock: newStock } : {}),
            dlc: editData.dlc ? editData.dlc.toISOString() : (locationEditProduct.dlc ? '' : undefined),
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


  // Regroupements calculés une seule fois par liste filtrée (au lieu d'un filtre par sous-catégorie).
  const productsByGroup = useMemo(() => {
    const bySub = new Map<string, Product[]>();
    const byCategoryOnly = new Map<string, Product[]>();
    const bySupplier = new Map<string, Product[]>();
    const unclassified: Product[] = [];
    const push = (map: Map<string, Product[]>, key: string, p: Product) => {
      const list = map.get(key);
      if (list) list.push(p);
      else map.set(key, [p]);
    };
    for (const p of filteredProducts) {
      if (p.subCategoryId) push(bySub, p.subCategoryId, p);
      else if (p.categoryId) push(byCategoryOnly, p.categoryId, p);
      else unclassified.push(p);
      if (p.supplierId) push(bySupplier, p.supplierId, p);
    }
    return { bySub, byCategoryOnly, bySupplier, unclassified };
  }, [filteredProducts]);

  const getProductsForSubCategory = (subCategoryId: string) => productsByGroup.bySub.get(subCategoryId) ?? [];
  const getProductsForSupplier = (supplierId: string) => productsByGroup.bySupplier.get(supplierId) ?? [];
  
  const canModify = userRole === 'Patron';
  const canModifyStock = userRole === 'Patron' || userRole === 'Magasin' || userRole === 'Dépôt';
  const canQuickAdd = userRole === 'Magasin' || userRole === 'Caucri';

  const getDlcBadgeClass = (dlc: string): string => {
    const dlcDate = parseISO(dlc);
    if (isPast(dlcDate)) return "bg-red-500 text-white";
    const daysRemaining = differenceInDays(dlcDate, new Date());
    if (daysRemaining <= dlcCriticalDays) return "bg-yellow-400 text-black";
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
      const dlc = nearestDlc(product);
      const lotCount = product.lots?.length ?? 0;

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
                        {dlc && (
                             <Badge variant="outline" className={getDlcBadgeClass(dlc)}>
                                DLC: {format(parseISO(dlc), 'dd/MM/yyyy')}
                                {viewMode === 'dlc' && ` (${differenceInDays(parseISO(dlc), new Date())}j)`}
                            </Badge>
                        )}
                        {lotCount > 0 && (
                            <Badge variant="outline" title="Stock réparti en plusieurs lots (DLC ou emplacements différents)">
                                {lotCount + 1} lots
                            </Badge>
                        )}
                        {viewMode === 'margin' && margin !== undefined && (
                            <Badge variant="outline" className={margin < 20 ? 'text-red-500 border-red-500' : ''}>
                               Marge: {margin.toFixed(2)}%
                            </Badge>
                        )}
                        {viewMode === 'shortage' && (
                <Select value={shortageSort} onValueChange={(v) => setShortageSort(v as ShortageSort)}>
                    <SelectTrigger className="h-9 w-56 shrink-0" aria-label="Trier les ruptures"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        {SHORTAGE_SORTS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                    </SelectContent>
                </Select>
            )}
            {viewMode === 'inactive' && (
                            <Badge variant="outline">
                                {lastOrderDate 
                                    ? `Dern. cmd/livr. : il y a ${formatDistanceToNow(parseISO(lastOrderDate), { addSuffix: false, locale: fr })}`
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
                        {canQuickAdd && !product.isStandby && (
                          <>
                            <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => handleOpenQuickAdd(product)} aria-label="Mettre au panier">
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
    const sections = mainCategories.map(category => {
      const subCatsWithProducts = getSubCategories(category.id).filter(sc => getProductsForSubCategory(sc.id).length > 0);
      const directProducts = productsByGroup.byCategoryOnly.get(category.id) ?? [];
      if (subCatsWithProducts.length === 0 && directProducts.length === 0) return null;
      const count = directProducts.length + subCatsWithProducts.reduce((n, sc) => n + getProductsForSubCategory(sc.id).length, 0);

      return (
        <AccordionItem value={category.id} key={category.id} className="border rounded-md px-4 bg-card">
          <AccordionTrigger className="text-lg font-semibold hover:no-underline">
            <span>{category.name.toUpperCase()} <span className="ml-2 text-sm font-normal text-muted-foreground">({count})</span></span>
          </AccordionTrigger>
          <AccordionContent>
            <Accordion type="multiple" className="w-full space-y-1">
              {subCatsWithProducts.map(subCategory => {
                const productsInSubCat = getProductsForSubCategory(subCategory.id);
                return (
                  <AccordionItem value={subCategory.id} key={subCategory.id} className="border-t">
                    <AccordionTrigger className="pl-4">{subCategory.name.toUpperCase()} ({productsInSubCat.length})</AccordionTrigger>
                    <AccordionContent className="pl-2 sm:pl-8 pt-4 space-y-2">
                        {productsInSubCat.map(renderProductItem)}
                    </AccordionContent>
                  </AccordionItem>
                )
              })}
              {directProducts.length > 0 && (
                <AccordionItem value={`${category.id}-direct`} className="border-t">
                  <AccordionTrigger className="pl-4 italic">Sans sous-catégorie ({directProducts.length})</AccordionTrigger>
                  <AccordionContent className="pl-2 sm:pl-8 pt-4 space-y-2">{directProducts.map(renderProductItem)}</AccordionContent>
                </AccordionItem>
              )}
            </Accordion>
          </AccordionContent>
        </AccordionItem>
      )
    }).filter(Boolean);

    if (productsByGroup.unclassified.length > 0) {
      sections.push(
        <AccordionItem value="__unclassified" key="__unclassified" className="border rounded-md px-4 bg-card">
          <AccordionTrigger className="text-lg font-semibold hover:no-underline italic">
            Non classés ({productsByGroup.unclassified.length})
          </AccordionTrigger>
          <AccordionContent className="pt-4 space-y-2">{productsByGroup.unclassified.map(renderProductItem)}</AccordionContent>
        </AccordionItem>
      );
    }
    return sections;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainCategories, getSubCategories, productsByGroup, userRole, viewMode, quickAddState, deleteMode, demandedQuantities, productLastOrderDates, parentDemandedQuantities]);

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
  }, [suppliers, productsByGroup, userRole, viewMode, quickAddState, deleteMode, demandedQuantities, productLastOrderDates, parentDemandedQuantities]);
  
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

  const isPatron = userRole === 'Patron';
  const statHighlights: { label: string; value: number; icon: typeof Package; accent: string; view?: ViewMode }[] = [
    { label: "Produits", value: productInsights.total, icon: Package, accent: "text-primary", view: "category" },
    { label: `Stock ≤ ${lowStockThreshold}`, value: productInsights.lowStock, icon: PackageX, accent: "text-amber-600", view: isPatron ? "shortage" : undefined },
    { label: `DLC < ${dlcWarningDays} j`, value: productInsights.expiring, icon: CalendarClock, accent: "text-rose-600", view: isPatron ? "dlc" : undefined },
    { label: "Stand-by", value: productInsights.standby, icon: PauseCircle, accent: "text-muted-foreground", view: isPatron ? "standby" : undefined },
  ];

  const views: { value: ViewMode; label: string; icon: typeof Package; patronOnly?: boolean }[] = [
    { value: "category", label: "Catégories", icon: ListTree },
    { value: "supplier", label: "Fournisseurs", icon: Users },
    { value: "alerts", label: "Alertes", icon: AlertTriangle },
    { value: "shortage", label: "Ruptures", icon: PackageX, patronOnly: true },
    { value: "dlc", label: "DLC", icon: CalendarClock, patronOnly: true },
    { value: "margin", label: "Marges", icon: BadgePercent, patronOnly: true },
    { value: "inactive", label: "Inactifs", icon: Hourglass, patronOnly: true },
    { value: "standby", label: "Stand-by", icon: PauseCircle, patronOnly: true },
    { value: "top", label: "Top ventes", icon: TrendingUp, patronOnly: true },
  ];
  const hasOpenAlert = stockAlerts.some((a) => a.status === 'Ouvert');

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        {statHighlights.map(({ label, value, icon: Icon, accent, view }) => {
          const content = (
            <>
              <span className="flex items-center justify-between gap-1">
                <span className="truncate text-[11px] font-medium text-muted-foreground sm:text-sm">{label}</span>
                <Icon className={`hidden h-4 w-4 shrink-0 sm:block ${accent}`} aria-hidden />
              </span>
              <span className="block text-lg font-semibold tabular-nums sm:text-2xl">{value}</span>
            </>
          );
          return view ? (
            <button
              key={label}
              type="button"
              onClick={() => setViewMode(view)}
              aria-pressed={viewMode === view}
              className={`rounded-xl border bg-card p-2.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-colors hover:border-primary/40 active:scale-[0.98] sm:p-4 ${viewMode === view ? "border-primary/50 ring-1 ring-primary/30" : ""}`}
            >
              {content}
            </button>
          ) : (
            <div key={label} className="rounded-xl border bg-card p-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.05)] sm:p-4">{content}</div>
          );
        })}
      </div>

      {/* Barre de recherche collée en haut pendant le défilement de la liste. */}
      <div className="sticky top-14 z-20 -mx-3 border-b bg-background/95 px-3 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:mx-0 sm:rounded-xl sm:border sm:px-3 lg:top-2">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              type="search"
              placeholder="Rechercher ou scanner…"
              className="h-11 w-full pl-10 pr-10 text-base [&::-webkit-search-cancel-button]:hidden"
              value={searchValue}
              onChange={handleSearchChange}
            />
            {searchValue && (
              <Button variant="ghost" size="icon" className="absolute right-0.5 top-1/2 h-10 w-10 -translate-y-1/2 text-muted-foreground" onClick={() => setSearchValue("")} aria-label="Effacer la recherche">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
          <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={() => setIsScannerOpen(true)} aria-label="Scanner un produit">
            <ScanLine className="h-5 w-5" />
          </Button>
          {canModifyStock && (
            <Button variant="outline" className="h-11 shrink-0 px-3" onClick={() => setMoveOpen(true)} aria-label="Déplacer un produit" title="Déplacer un produit (bip produit, bip emplacement)">
              <MapPin className="h-5 w-5 sm:mr-2" /><span className="hidden sm:inline">Déplacer</span>
            </Button>
          )}
          {canModify && (
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="outline" className="hidden h-11 px-3 sm:inline-flex" onClick={() => setIsPriceTagGeneratorOpen(true)}>
                <Sparkles className="mr-2 h-4 w-4" />Vignettes
              </Button>
              <Button variant={deleteMode ? "destructive" : "outline"} size="icon" className={deleteMode ? "h-11 w-11" : "hidden h-11 w-11 sm:inline-flex"} onClick={() => setDeleteMode(!deleteMode)} aria-label={deleteMode ? "Quitter le mode suppression" : "Mode suppression"} aria-pressed={deleteMode}>
                <Trash2 className="h-4 w-4" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="h-11 w-11 sm:hidden" aria-label="Autres actions">
                    <MoreHorizontal className="h-5 w-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setIsPriceTagGeneratorOpen(true)}><Sparkles className="mr-2 h-4 w-4" />Vignettes de prix</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setDeleteMode(!deleteMode)}><Trash2 className="mr-2 h-4 w-4" />{deleteMode ? "Quitter le mode suppression" : "Mode suppression"}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button className="h-11 px-3 sm:px-4" onClick={handleAdd} aria-label="Nouveau produit">
                <Plus className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Nouveau produit</span>
              </Button>
            </div>
          )}
        </div>
      </div>

    <Tabs value={viewMode} onValueChange={(value) => setViewMode(value as ViewMode)}>
        <div className="flex items-center justify-between gap-2">
            <TabsList className="no-scrollbar h-auto w-full justify-start overflow-x-auto sm:w-auto">
              {views
                .filter((v) => !v.patronOnly || isPatron)
                .map(({ value, label, icon: Icon }) => (
                  <TabsTrigger key={value} value={value} className="relative shrink-0 gap-1.5 px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                    <Icon className="h-4 w-4" aria-hidden />
                    {label}
                    {value === "alerts" && hasOpenAlert && (
                      <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-red-500" aria-label="Alerte ouverte" />
                    )}
                  </TabsTrigger>
                ))}
            </TabsList>
            {viewMode === 'inactive' && (
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => setInactiveSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}>
                    {inactiveSortOrder === 'asc' ? <ArrowUp className="mr-2 h-4 w-4" /> : <ArrowDown className="mr-2 h-4 w-4" />}
                    {inactiveSortOrder === 'asc' ? 'Ancien' : 'Récent'}
                </Button>
            )}
        </div>
        {renderView()}
    </Tabs>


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
        <DialogContent className="max-h-[100dvh] overflow-y-auto">
            <DialogHeader>
                <DialogTitle>Gérer {locationEditProduct?.name.toUpperCase()}</DialogTitle>
                {!!locationEditProduct?.lots?.length && (
                  <DialogDescription>Stock réparti en plusieurs lots : les champs ci-dessous décrivent le lot principal, le stock est le total.</DialogDescription>
                )}
            </DialogHeader>
            <div className="py-4 space-y-4">
                 <div>
                    <Label>{locationEditProduct?.lots?.length ? "Localisation du lot principal" : "Localisation"}</Label>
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
                    <Label>{locationEditProduct?.lots?.length ? "Stock total (tous lots)" : "Stock"}</Label>
                    <Input type="number" step="any" value={editData.stock} onChange={(e) => setEditData(d => ({...d, stock: e.target.value}))}/>
                 </div>
                 <div>
                    <Label>DLC</Label>
                    <DlcPicker value={editData.dlc} onChange={(date) => setEditData(d => ({...d, dlc: date}))} disabled={false} />
                 </div>
                 {locationEditProduct && (
                   <LotManager
                     product={locationEditProduct}
                     locations={locations}
                     onChanged={(updated) => {
                       // Le lot principal a pu changer (DLC, emplacement, stock) : on repart de la fiche à jour.
                       handleLocationEdit(updated);
                       void dataContext?.refresh.products();
                     }}
                   />
                 )}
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
      <MoveProductDialog open={moveOpen} onOpenChange={setMoveOpen} products={products} locations={locations} onMoved={() => void dataContext?.refresh.products()} />
      <PriceTagGenerator
        isOpen={isPriceTagGeneratorOpen}
        onOpenChange={setIsPriceTagGeneratorOpen}
        products={products}
      />
    </div>
  );
}
