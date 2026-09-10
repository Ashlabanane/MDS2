
"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from 'next/link';
import Image from "next/image";
import { onSnapshot, doc, collection, writeBatch, deleteDoc, runTransaction, updateDoc, addDoc, setDoc, getDocs, query } from "firebase/firestore";
import { db } from "@/lib/firebase";

import type { Order, Product, Location, OrderItem, Supplier, Pallet, Category, Rayon, UserRole, Client, Reception, ReceptionStatus, ReceptionItem, HistoryEntry, StockAlert } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { useIsMobile } from "@/hooks/use-mobile";
import { useToast } from "@/hooks/use-toast";
import { useDebounce } from "@/hooks/use-debounce";
import { cn, calculateMargin, normalizeString } from "@/lib/utils";
import { parseISO, format, differenceInDays } from "date-fns";

// UI Components
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DlcPicker } from "@/components/products/StockEditDialog";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Alert } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, ArrowLeft, Check, ScanLine, Warehouse, Archive, Truck, ZoomIn, Save, X, Users, Package, CalendarClock, PlusCircle, Search, ChevronDown, Trash2, Container as PalletIcon, AlertTriangle, Send, Plus, Minus, MoreVertical, FileSignature } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";


// Dynamic Imports for larger components
import dynamic from 'next/dynamic';
const ProductDetailDialog = dynamic(() => import('@/components/products/ProductDetailDialog'));
const ProductForm = dynamic(() => import('@/components/products/ProductForm'));
const AssignBarcodeDialog = dynamic(() => import('@/components/products/AssignBarcodeDialog'));

type EditingItemState = {
    productId: string;
    deliveredQuantity: number | string;
    dlc?: Date;
    locationId: string;
    aisle?: string;
    rack?: number;
    height?: number;
}

const productHasBarcode = (product: Product, barcode: string): boolean => {
    const oldBarcode = (product as any).barcode;
    const oldBarcodes = (product as any).barcodes;
    return product.barcode1 === barcode ||
           product.barcode2 === barcode ||
           product.cartonBarcode1 === barcode ||
           product.cartonBarcode2 === barcode ||
           (oldBarcode && oldBarcode === barcode) ||
           (Array.isArray(oldBarcodes) && oldBarcodes.includes(barcode));
};

function ProductSearchDialog({ products, currentItems, onSelect }: { products: Product[], currentItems: OrderItem[], onSelect: (product: Product, quantity: number) => void }) {
    const [search, setSearch] = useState("");
    const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
    const [quantity, setQuantity] = useState<number | string>(1);

    const filteredProducts = useMemo(() => {
        if (search.length < 2) return [];
        const normalizedSearch = normalizeString(search);
        return products.filter(p => normalizeString(p.name).includes(normalizedSearch));
    }, [products, search]);
    
    const handleSelectProduct = (product: Product) => {
        setSelectedProduct(product);
        setSearch(product.name.toUpperCase());
        const existingItem = currentItems.find(item => item.productId === product.id);
        if (existingItem) {
            setQuantity(existingItem.originalQuantity);
        } else {
            setQuantity(1);
        }
    };

    const handleAdd = () => {
        if (selectedProduct && Number(quantity) > 0) {
            onSelect(selectedProduct, Number(quantity));
        }
    };

    if (selectedProduct) {
        return (
            <div className="space-y-4">
                <div className="flex items-center gap-4 p-4 border rounded-md bg-muted/50">
                    <Image src={selectedProduct.image} alt={selectedProduct.name} width={60} height={60} className="rounded" />
                    <p className="font-semibold text-lg">{selectedProduct.name.toUpperCase()}</p>
                </div>
                <div className="space-y-2">
                    <Label htmlFor="quantity-input">Quantité</Label>
                    <Input
                      id="quantity-input"
                      type="number"
                      value={quantity}
                      onChange={e => setQuantity(e.target.value)}
                      min={1}
                      autoFocus
                      onKeyDown={(e) => { if (e.key === 'Enter') handleAdd() }}
                    />
                </div>
                <DialogFooter className="pt-4">
                    <Button variant="ghost" onClick={() => { setSelectedProduct(null); setSearch(''); setQuantity(1); }}>Changer de produit</Button>
                    <Button onClick={handleAdd}>Ajouter</Button>
                </DialogFooter>
            </div>
        )
    }

    return (
        <div className="space-y-4">
            <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                <Input placeholder="Rechercher un produit..." className="pl-10" value={search} onChange={e => setSearch(e.target.value)} autoFocus />
            </div>
            <ScrollArea className="h-72">
                <div className="space-y-2">
                    {search.length < 2 ? (
                        <p className="text-center text-muted-foreground pt-10">Veuillez taper au moins 2 caractères.</p>
                    ) : filteredProducts.length > 0 ? (
                        filteredProducts.map(p => (
                            <div key={p.id} className="flex items-center gap-2 p-2 border rounded-md hover:bg-muted cursor-pointer" onClick={() => handleSelectProduct(p)}>
                                <Image src={p.image} alt={p.name} width={40} height={40} className="rounded" />
                                <span className="flex-grow">{p.name.toUpperCase()}</span>
                                <Button size="sm" variant="outline" asChild><div className="pointer-events-none">Sélectionner</div></Button>
                            </div>
                        ))
                    ) : (
                        <p className="text-center text-muted-foreground pt-10">Aucun produit trouvé.</p>
                    )}
                </div>
            </ScrollArea>
        </div>
    );
}

function EditItemDialog({
  isOpen,
  onClose,
  item,
  product,
  locations,
  onSave,
  onUpdateProductDetails,
  onReport,
}: {
  isOpen: boolean;
  onClose: () => void;
  item: OrderItem;
  product: Product;
  locations: Location[];
  onSave: (productId: string, updates: Partial<OrderItem>) => void;
  onUpdateProductDetails: (productId: string, updates: Partial<Product>) => void;
  onReport: (item: OrderItem) => void;
}) {
    const [deliveredQuantity, setDeliveredQuantity] = useState<number | string>(item.deliveredQuantity ?? item.originalQuantity);
    const [dlc, setDlc] = useState<Date | undefined>(item.dlc ? parseISO(item.dlc) : undefined);
    const [locationId, setLocationId] = useState<string>(item.locationId || product.locationId || '');
    const [aisle, setAisle] = useState<string>(item.aisle || product.aisle || '');
    const [rack, setRack] = useState<number | undefined>(item.rack || product.rack);
    const [height, setHeight] = useState<number | undefined>(item.height || product.height);
    const [stock, setStock] = useState<number | string>(product.stock);
     const [actualWeights, setActualWeights] = useState<string[]>(
        Array.from({ length: Number(deliveredQuantity) || 0 }, (_, i) => (item.actualWeights?.[i] ?? '').toString())
    );
    
    useEffect(() => {
        const qty = Number(deliveredQuantity);
        if(!isNaN(qty)) {
            setActualWeights(currentWeights => {
                const newWeights = [...currentWeights];
                if (newWeights.length > qty) {
                    return newWeights.slice(0, qty);
                }
                while (newWeights.length < qty) {
                    newWeights.push('');
                }
                return newWeights;
            });
        }
    }, [deliveredQuantity]);

    const handleWeightChange = (index: number, value: string) => {
        setActualWeights(currentWeights => {
            const newWeights = [...currentWeights];
            newWeights[index] = value;
            return newWeights;
        });
    };


    const selectedLocation = useMemo(() => locations.find(l => l.id === locationId), [locations, locationId]);

    const aisles = useMemo(() => {
        if (!selectedLocation?.aisleCount) return [];
        return Array.from({ length: selectedLocation.aisleCount }, (_, i) => String.fromCharCode(65 + i));
    }, [selectedLocation]);
    const racks = useMemo(() => {
        if (!selectedLocation?.rackCount) return [];
        return Array.from({ length: selectedLocation.rackCount }, (_, i) => i + 1);
    }, [selectedLocation]);
    const heights = useMemo(() => {
        if (!selectedLocation?.heightCount) return [];
        return Array.from({ length: selectedLocation.heightCount }, (_, i) => i + 1);
    }, [selectedLocation]);

    const handleSave = () => {
        // 1. OrderItem updates (delivery-specific data)
        onSave(item.productId, {
            deliveredQuantity: Number(deliveredQuantity),
            dlc: dlc?.toISOString(),
            locationId: locationId,
            aisle: aisle,
            rack: rack,
            height: height,
            actualWeights: product.isPricePerKg ? actualWeights.map(w => parseFloat(w) || 0) : undefined,
        });

        // 2. Product updates (master data)
        const productUpdates: Partial<Product> = {
            stock: Number(stock),
            locationId: locationId,
            aisle: aisle,
            rack: rack,
            height: height,
        };
        
        onUpdateProductDetails(product.id, productUpdates);

        onClose();
    };
    
    const handleReport = () => {
        onReport(item);
        onClose();
    }

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Modifier: {product.name.toUpperCase()}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4">
                     <p className="text-sm">Stock actuel: <span className="font-semibold">{product.stock}</span></p>
                     <div>
                        <Label>Nouveau stock:</Label>
                        <Input type="number" value={stock} onChange={e => setStock(e.target.value)} placeholder="Nouveau stock"/>
                    </div>
                    <div>
                        <Label>Quantité Livrée</Label>
                        <Input type="number" value={deliveredQuantity} onChange={e => setDeliveredQuantity(e.target.value)} />
                    </div>
                    {product.isPricePerKg && (
                        <div>
                            <Label>Poids réels par colis (kg)</Label>
                            <div className="grid grid-cols-2 gap-2 mt-2">
                                {Array.from({ length: Number(deliveredQuantity) || 0 }).map((_, index) => (
                                    <div key={index} className="relative">
                                        <Input
                                            type="number"
                                            step="any"
                                            value={actualWeights[index] || ''}
                                            onChange={e => handleWeightChange(index, e.target.value)}
                                            placeholder={`Poids colis ${index + 1}`}
                                            className="pr-8"
                                        />
                                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">kg</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    <div>
                        <Label>DLC</Label>
                        <DlcPicker value={dlc} onChange={setDlc} disabled={false} />
                    </div>
                    <div>
                        <Label>Localisation</Label>
                        <Select onValueChange={val => { setLocationId(val); setAisle(''); setRack(undefined); setHeight(undefined); }} value={locationId}>
                            <SelectTrigger><SelectValue placeholder="Choisir..."/></SelectTrigger>
                            <SelectContent>{locations.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent>
                        </Select>
                    </div>
                    {selectedLocation && (
                        <div className="grid grid-cols-3 gap-2">
                             <div className="space-y-1">
                                <Label>Allée</Label>
                                <Select onValueChange={setAisle} value={aisle}>
                                    <SelectTrigger><SelectValue placeholder="-"/></SelectTrigger>
                                    <SelectContent>{aisles.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
                                </Select>
                            </div>
                             <div className="space-y-1">
                                <Label>Rack</Label>
                                <Select onValueChange={v => setRack(parseInt(v))} value={rack?.toString()}>
                                    <SelectTrigger><SelectValue placeholder="-"/></SelectTrigger>
                                    <SelectContent>{racks.map(r => <SelectItem key={r} value={r.toString()}>{r}</SelectItem>)}</SelectContent>
                                </Select>
                            </div>
                             <div className="space-y-1">
                                <Label>Hauteur</Label>
                                <Select onValueChange={(v) => setHeight(parseInt(v))} value={height?.toString()}>
                                    <SelectTrigger><SelectValue placeholder="-"/></SelectTrigger>
                                    <SelectContent>{heights.map(h => <SelectItem key={h} value={h.toString()}>{h < 10 ? '0'+h : h}</SelectItem>)}</SelectContent>
                                </Select>
                            </div>
                        </div>
                    )}
                </div>
                <DialogFooter className="justify-between">
                     <Button variant="outline" onClick={handleReport}>Reporter</Button>
                    <div className="flex gap-2">
                        <Button variant="secondary" onClick={onClose}>Annuler</Button>
                        <Button onClick={handleSave}>Sauvegarder</Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

export default function PrepareOrderPage() {
    const router = useRouter();
    const params = useParams();
    const orderId = params.orderId as string;
    
    const { user, userRole } = useAuth();
    const { toast } = useToast();
    const isMobile = useIsMobile();

    // Data states
    const [order, setOrder] = useState<Order | null>(null);
    const [allOrders, setAllOrders] = useState<Order[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [locations, setLocations] = useState<Location[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    // UI and Logic states
    const [preparedItems, setPreparedItems] = useState<{ [key: string]: boolean }>({});
    const [currentItems, setCurrentItems] = useState<OrderItem[]>([]);
    const [editingItem, setEditingItem] = useState<OrderItem | null>(null);
    const [unmatchedBarcode, setUnmatchedBarcode] = useState<string | null>(null);
    const scanInputRef = useRef<HTMLInputElement>(null);
    const [isAddProductDialogOpen, setIsAddProductDialogOpen] = useState(false);
    const [nameText, setNameText] = useState('');
    const [isNamePopoverOpen, setIsNamePopoverOpen] = useState(false);
    const [isScanMode, setIsScanMode] = useState(false);
    const [deleteMode, setDeleteMode] = useState(false);
    const [zoomedProduct, setZoomedProduct] = useState<Product | null>(null);
    const [openAccordions, setOpenAccordions] = useState<string[]>([]);
    const [isConfirmCloseOpen, setIsConfirmCloseOpen] = useState(false);

    // Fetch all necessary data
    useEffect(() => {
        if (!orderId) return;
        
        setIsLoading(true);
        const subscriptions: (() => void)[] = [];
    
        const subscribeToCollection = (collectionName: string, setter: React.Dispatch<React.SetStateAction<any[]>>, sortFn?: (a: any, b: any) => number) => {
            const q = query(collection(db, collectionName));
            const unsubscribe = onSnapshot(q, (snapshot) => {
                const data: any[] = [];
                snapshot.forEach(doc => data.push({ id: doc.id, ...doc.data() }));
                setter(sortFn ? data.sort(sortFn) : data);
            }, (error) => {
                console.error(`Error fetching ${collectionName}:`, error);
                toast({ variant: 'destructive', title: `Erreur de chargement: ${collectionName}` });
            });
            return unsubscribe;
        };

        const orderUnsub = onSnapshot(doc(db, "orders", orderId), (doc) => {
            if (doc.exists()) {
                const orderData = { id: doc.id, ...doc.data() } as Order;
                setOrder(orderData);
                setCurrentItems(orderData.items);
                setNameText(orderData.name || '');
            } else {
                toast({ variant: 'destructive', title: 'Commande non trouvée' });
                router.push('/?tab=orders&orderStatus=Validé');
            }
            setIsLoading(false);
        }, (error) => {
            console.error("Error fetching order:", error);
            toast({ variant: 'destructive', title: 'Erreur de chargement', description: "Impossible de charger la commande." });
            setIsLoading(false);
        });
        subscriptions.push(orderUnsub);

        subscriptions.push(subscribeToCollection('orders', setAllOrders));
        subscriptions.push(subscribeToCollection('products', setProducts, (a, b) => a.name.localeCompare(b.name)));
        subscriptions.push(subscribeToCollection('locations', setLocations, (a, b) => a.name.localeCompare(b.name)));

        const preparedItemsUnsub = onSnapshot(collection(db, `orders/${orderId}/preparedItems`), (snapshot) => {
            const items: { [key: string]: boolean } = {};
            snapshot.forEach((doc) => { items[doc.id] = true; });
            setPreparedItems(items);
        });
        subscriptions.push(preparedItemsUnsub);
        
        return () => {
            subscriptions.forEach(unsub => unsub());
        };
    }, [orderId, router, toast]);

    // Focus scan input
    useEffect(() => {
        if (isScanMode && !isLoading && !editingItem && !isAddProductDialogOpen && !unmatchedBarcode) {
          const intervalId = setInterval(() => {
            if (scanInputRef.current && document.activeElement !== scanInputRef.current) {
              if (!document.querySelector('[role="alertdialog"]') && !document.querySelector('[role="dialog"]')) {
                scanInputRef.current.focus();
              }
            }
          }, 300);
          return () => clearInterval(intervalId);
        }
    }, [isScanMode, isLoading, editingItem, isAddProductDialogOpen, unmatchedBarcode]);
    
    // Handlers
    const onUpdateOrderItems = useCallback(async (orderId: string, items: OrderItem[]) => {
        try {
            const orderRef = doc(db, 'orders', orderId);
            const cleanedItems = items.map(item => {
                const { product, ...rest } = item as any; // remove product property if it exists
                const cleanItem: { [key: string]: any } = { ...rest };
                Object.keys(cleanItem).forEach(key => { if (cleanItem[key] === undefined) delete cleanItem[key]; });
                return cleanItem as OrderItem;
            });
            await updateDoc(orderRef, { items: cleanedItems });
        } catch (error) { console.error('Error updating order items:', error); }
    }, []);

    const handleAddItem = (product: Product, quantity: number) => {
        const existingItemIndex = currentItems.findIndex(item => item.productId === product.id);

        let newItems;
        if (existingItemIndex > -1) {
            newItems = [...currentItems];
            newItems[existingItemIndex] = {
                ...newItems[existingItemIndex],
                originalQuantity: quantity
            };
            toast({ title: `Quantité de "${product.name}" mise à jour à ${quantity}.` });
        } else {
            const newItem: OrderItem = {
                productId: product.id,
                productName: product.name,
                originalQuantity: quantity,
                orderAsUnits: !product.isPack,
            };
            newItems = [...currentItems, newItem];
            toast({ title: `${quantity} x "${product.name}" ajouté(s).` });
        }

        setCurrentItems(newItems);
        onUpdateOrderItems(orderId, newItems);
        setIsAddProductDialogOpen(false);
    };

    const handleRemoveItem = (productId: string) => {
        const newItems = currentItems.filter(item => item.productId !== productId);
        setCurrentItems(newItems);
        onUpdateOrderItems(orderId, newItems);
        toast({ title: 'Produit retiré de la commande.' });
    };

    const handleReportItem = async (itemToReport: OrderItem) => {
        if (!order) return;

        // Find the target order (latest, unnamed 'Panier')
        const targetOrder = allOrders
            .filter(o => o.status === 'Panier' && !o.name)
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];

        const updatedCurrentOrderItems = currentItems.filter(item => 
            !(item.productId === itemToReport.productId && item.orderAsUnits === itemToReport.orderAsUnits)
        );
        
        try {
            await runTransaction(db, async (transaction) => {
                const currentOrderRef = doc(db, 'orders', order.id);
                transaction.update(currentOrderRef, { items: updatedCurrentOrderItems });

                if (targetOrder) {
                    const targetOrderRef = doc(db, 'orders', targetOrder.id);
                    const newItems = [...targetOrder.items];
                    const existingItemIndex = newItems.findIndex(i => i.productId === itemToReport.productId && i.orderAsUnits === itemToReport.orderAsUnits);
                    
                    if (existingItemIndex > -1) {
                        newItems[existingItemIndex].originalQuantity += itemToReport.originalQuantity;
                    } else {
                        newItems.push(itemToReport);
                    }
                    transaction.update(targetOrderRef, { items: newItems });
                } else {
                    const newOrderRef = doc(collection(db, "orders"));
                    const newOrderData: Omit<Order, 'id'> = {
                        requester: userRole || 'Patron',
                        items: [itemToReport],
                        status: 'Panier',
                        date: new Date().toISOString(),
                    };
                    transaction.set(newOrderRef, newOrderData);
                }
            });

            setCurrentItems(updatedCurrentOrderItems);
            toast({ title: "Produit reporté", description: `"${itemToReport.productName}" a été déplacé.` });

        } catch (e) {
            console.error("Failed to report item:", e);
            toast({ variant: 'destructive', title: 'Erreur', description: 'Le produit n\'a pas pu être reporté.' });
        }
    };


    const handleNameSave = async () => {
      if (order) {
        await updateDoc(doc(db, 'orders', order.id), { name: nameText });
        setIsNamePopoverOpen(false);
        toast({ title: "Nom de la commande mis à jour." });
      }
    }
    
    const handleUpdateProductDetails = useCallback(async (productId: string, updates: Partial<Product>) => {
        try {
            const productRef = doc(db, "products", productId);
            const cleanedUpdates: { [key: string]: any } = { ...updates };
            Object.keys(cleanedUpdates).forEach(key => {
                const typedKey = key as keyof typeof cleanedUpdates;
                if (cleanedUpdates[typedKey] === undefined) {
                    delete cleanedUpdates[typedKey];
                }
            });
            await updateDoc(productRef, cleanedUpdates);
        } catch (error) {
            console.error("Error updating product details:", error);
        }
    }, []);


    const handleSaveItemChanges = (productId: string, updates: Partial<OrderItem>) => {
        const newItems = currentItems.map(item =>
          item.productId === productId ? { ...item, ...updates } : item
        );
        setCurrentItems(newItems);
        onUpdateOrderItems(orderId, newItems);
    };

    const handleEdit = (product: Product) => {
        const item = currentItems.find(i => i.productId === product.id);
        if (item) {
            setEditingItem(item);
        }
    };
    
    const { groupedItems, sortedLocationNames } = useMemo(() => {
        const groups: { [locationName: string]: (OrderItem & { product?: Product })[] } = {};
        currentItems.forEach(item => {
            const product = products.find(p => p.id === item.productId);
            const locationName = locations.find(l => l.id === product?.locationId)?.name || "Non classé";
            if (!groups[locationName]) groups[locationName] = [];
            groups[locationName].push({ ...item, product });
        });
        const sortedNames = Object.keys(groups).sort((a, b) => {
            if (a === "Non classé") return 1; if (b === "Non classé") return -1;
            return a.localeCompare(b);
        });
        return { groupedItems: groups, sortedLocationNames: sortedNames };
    }, [currentItems, products, locations]);
    
    const handleScan = (barcode: string) => {
        if (scanInputRef.current) scanInputRef.current.value = "";
        const product = products.find(p => productHasBarcode(p, barcode));
        if (!product) {
            setUnmatchedBarcode(barcode);
            toast({ variant: 'destructive', title: 'Produit non reconnu' });
            return;
        }
        const itemInOrder = currentItems.find(item => item.productId === product.id);
        if (!itemInOrder) {
            toast({ variant: 'destructive', title: 'Produit non dans la commande', description: product.name.toUpperCase() });
            return;
        }
        
        // Validation for weighted products
        if (product.isPricePerKg) {
             setEditingItem(itemInOrder);
             return;
        }

        if (product.stock === 0) {
            toast({ variant: "destructive", title: "Produit en rupture de stock", description: `${product.name.toUpperCase()} ne peut pas être préparé.`});
            setEditingItem(itemInOrder);
            return;
        }
        if (itemInOrder.originalQuantity === 1) {
            setCurrentItems(prevItems => prevItems.map(item => item.productId === product.id ? { ...item, deliveredQuantity: 1 } : item));
            handleTogglePrepared(product.id);
        } else {
            setEditingItem(itemInOrder);
        }
    };
    
    const handleTogglePrepared = async (productId: string) => {
        const docRef = doc(db, `orders/${orderId}/preparedItems`, productId);
        if (preparedItems[productId]) await deleteDoc(docRef);
        else await setDoc(docRef, { prepared: true, timestamp: new Date() });
    };

    const runDeliveryTransaction = async (isForced: boolean) => {
        try {
            const productDocs = await getDocs(query(collection(db, "products")));
            const productsData = new Map(productDocs.docs.map(doc => [doc.id, doc.data() as Product]));
            
            await runTransaction(db, async (transaction) => {
                const orderRef = doc(db, "orders", orderId);
    
                const itemsToDecrementStock = currentItems.filter(item => {
                     if (!isForced) {
                        return preparedItems[item.productId];
                    }
                    const product = productsData.get(item.productId);
                    if (!product) return false;
                    return preparedItems[item.productId] && (item.deliveredQuantity ?? item.originalQuantity) > 0;
                });
    
                itemsToDecrementStock.forEach((item) => {
                    const productData = productsData.get(item.productId);
                    if (productData) {
                        const productRef = doc(db, "products", item.productId);
                        const deliveredQty = item.deliveredQuantity ?? item.originalQuantity;
                        let quantityToDecrement: number;
    
                        if (productData.isPack && !item.orderAsUnits) {
                            quantityToDecrement = deliveredQty;
                        } else if (productData.isPack && item.orderAsUnits) {
                            quantityToDecrement = deliveredQty / (productData.packQuantity || 1);
                        } else {
                            quantityToDecrement = deliveredQty;
                        }
                        const newStock = Math.max(0, (productData.stock || 0) - quantityToDecrement);
                        transaction.update(productRef, { stock: newStock });
                    }
                });
                
                const finalItems = currentItems.map(item => {
                    const isPrepared = preparedItems[item.productId];
                    
                    if (isPrepared) {
                        return { ...item, deliveredQuantity: item.deliveredQuantity ?? item.originalQuantity };
                    }
                    
                    const product = productsData.get(item.productId);
                    if (isForced || !product || product.stock === 0) {
                        return { ...item, deliveredQuantity: 0 };
                    }

                    return item; // Should not be reached with canDeliver logic
                });

                const isPartialDelivery = finalItems.some(item => (item.deliveredQuantity ?? item.originalQuantity) < item.originalQuantity);
                
                const cleanedFinalItems = finalItems.map(item => {
                    const { product, ...rest } = item as any;
                    const cleanItem: { [key: string]: any } = { ...rest };
                    Object.keys(cleanItem).forEach(key => { if (cleanItem[key] === undefined) delete cleanItem[key]; });
                    return cleanItem as OrderItem;
                });

                transaction.update(orderRef, { items: cleanedFinalItems, isPartial: isPartialDelivery, status: "Livré" });
            });
            router.push('/?tab=orders&orderStatus=Validé');
        } catch (error) {
            console.error("Error finalizing delivery:", error);
            toast({ variant: 'destructive', title: 'Erreur de livraison', description: 'La commande n\'a pas pu être finalisée.' });
        }
    };
    
    const handleDeliveryConfirmation = () => runDeliveryTransaction(false);
    const handleForceDelivery = () => runDeliveryTransaction(true);

    const canDeliver = useMemo(() => {
        return currentItems.every(item => {
            const product = products.find(p => p.id === item.productId);
            if (!product) return true; // Should not happen, but as a safeguard
            return preparedItems[item.productId] || product.stock === 0;
        });
    }, [currentItems, preparedItems, products]);

    const confirmClose = () => {
        setIsConfirmCloseOpen(false);
    };
    
    if (isLoading || !order) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-background">
                <Loader2 className="h-16 w-16 animate-spin text-primary" />
            </div>
        );
    }
    
    const locationString = (product: Product) => {
        if (!product.aisle && !product.rack && !product.height) return 'N/A';
        const aisle = product.aisle || '';
        const rack = product.rack || '';
        const height = product.height ? (product.height < 10 ? '0' + product.height : product.height) : '';
        return `${aisle}${rack}${height}`;
    }

    const renderProductRow = (item: OrderItem & {product?: Product}) => {
        const product = item.product;
        if (!product) return null;
        
        const isPrepared = !!preparedItems[item.productId];
        const isOutOfStock = product.stock === 0;

        let cannotBePrepared = false;
        if (product.isPricePerKg) {
            const deliveredQty = item.deliveredQuantity ?? item.originalQuantity;
            if (deliveredQty > 0) {
                const weightsAreMissing = !item.actualWeights ||
                                          item.actualWeights.length !== deliveredQty ||
                                          item.actualWeights.some(w => !w || w <= 0);
                if (weightsAreMissing) {
                    cannotBePrepared = true;
                }
            }
        }

        let rowBgClass = 'bg-background';
        if (isPrepared) {
            rowBgClass = 'bg-green-100 dark:bg-green-900/50';
        } else if (isOutOfStock) {
            rowBgClass = 'bg-red-100 dark:bg-red-900/50 border-red-200';
        }
        
        return (
             <div key={`${item.productId}-${item.orderAsUnits}`} className={cn("flex flex-col gap-2 p-1.5 rounded-md transition-colors text-sm border", rowBgClass)}>
                <div className="flex items-center gap-2">
                     <Button variant="ghost" className="p-0 h-auto" onClick={() => setZoomedProduct(product)}>
                        <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md object-cover aspect-square"/>
                    </Button>
                    <div className="flex-grow">
                        <p className="font-semibold">{product.name.toUpperCase()}</p>
                        <p className="text-sm text-muted-foreground">
                            Qté: <span className="font-semibold text-base text-foreground">{item.originalQuantity}</span>
                             <Badge variant="outline" className="ml-2">
                                <Warehouse className="h-3 w-3 mr-1"/>
                                {locationString(product)}
                             </Badge>
                        </p>
                    </div>
                     <div className="flex items-center gap-1">
                         {userRole === 'Patron' && deleteMode && (
                           <AlertDialog>
                                <AlertDialogTrigger asChild><Button size="icon" variant="destructive" className="shrink-0 h-8 w-8"><Trash2 className="h-4 w-4" /></Button></AlertDialogTrigger>
                                <AlertDialogContent>
                                    <AlertDialogHeader><AlertDialogTitle>Supprimer {product.name.toUpperCase()}?</AlertDialogTitle></AlertDialogHeader>
                                    <AlertDialogFooter>
                                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                                        <AlertDialogAction onClick={() => handleRemoveItem(product.id)}>Supprimer</AlertDialogAction>
                                    </AlertDialogFooter>
                                </AlertDialogContent>
                           </AlertDialog>
                         )}
                        <Button size="icon" variant="outline" className="shrink-0 h-8 w-8" onClick={() => setEditingItem(item)}>
                            <Archive className="h-4 w-4" />
                        </Button>
                        <Button size="icon" variant={isPrepared ? "secondary" : "default"} onClick={() => handleTogglePrepared(item.productId)} className="shrink-0 h-8 w-8" disabled={(isOutOfStock && !isPrepared) || (!isPrepared && cannotBePrepared)}>
                            <Check className="h-4 w-4"/>
                        </Button>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="flex flex-col h-screen bg-muted/20">
            <header className="flex flex-wrap items-center p-2 border-b gap-2 shrink-0 h-auto bg-background z-10">
                 <Button variant="outline" size="icon" asChild>
                    <Link href="/?tab=orders&orderStatus=Validé">
                        <ArrowLeft className="h-4 w-4" />
                    </Link>
                </Button>
                <div className="flex-grow">
                     <h1 className="text-base font-bold font-headline text-foreground truncate">
                        {nameText.toUpperCase() || `#${order.id.slice(0, 5)}`}
                    </h1>
                </div>
                 <div className="flex items-center gap-2">
                     <div className="flex items-center space-x-2">
                        <Switch id="scan-mode" checked={isScanMode} onCheckedChange={setIsScanMode} />
                        <Label htmlFor="scan-mode" className="text-xs">Scan</Label>
                    </div>
                    {userRole === 'Patron' && (
                        <div className="flex items-center space-x-2">
                            <Switch id="delete-mode" checked={deleteMode} onCheckedChange={setDeleteMode} />
                            <Label htmlFor="delete-mode" className="text-xs text-destructive">Suppr.</Label>
                        </div>
                    )}
                     <Dialog open={isAddProductDialogOpen} onOpenChange={setIsAddProductDialogOpen}>
                        <DialogTrigger asChild>
                            <Button variant="outline" size="icon"><PlusCircle/></Button>
                        </DialogTrigger>
                        <DialogContent className="max-w-xl">
                            <DialogHeader><DialogTitle>Ajouter un produit</DialogTitle></DialogHeader>
                            <ProductSearchDialog products={products} currentItems={currentItems} onSelect={handleAddItem} />
                        </DialogContent>
                    </Dialog>
                    <div className="relative">
                        <ScanLine className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                            ref={scanInputRef}
                            placeholder="Scanner..."
                            className="pl-7 h-9 w-28"
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    handleScan(e.currentTarget.value);
                                    e.preventDefault();
                                }
                            }}
                        />
                    </div>
                </div>
            </header>
            
            <main className="flex-grow p-2 sm:p-4 overflow-y-auto pb-4">
                <div className="mt-4">
                    <Accordion type="multiple" className="w-full space-y-2">
                        {sortedLocationNames.map(locationName => {
                            const itemsInLocation = groupedItems[locationName];
                            const preparedInLocation = itemsInLocation.reduce((count, item) => {
                                 const product = item.product;
                                 if (!product) return count;

                                const isConsideredDone = preparedItems[item.productId] || product.stock === 0;

                                if (isConsideredDone) {
                                    count++;
                                }
                                return count;
                            }, 0);
                            const isLocationComplete = preparedInLocation === itemsInLocation.length;
                            
                             let isPartialInLocation = false;
                            for(const item of itemsInLocation) {
                                 if (item.deliveredQuantity !== undefined && item.deliveredQuantity < item.originalQuantity) {
                                     isPartialInLocation = true;
                                     break;
                                 }
                            }

                            return (
                            <AccordionItem value={locationName} key={locationName} className="border rounded-md px-2 sm:px-4 bg-card mb-2">
                                <AccordionTrigger className="text-sm sm:text-base font-semibold hover:no-underline py-3">
                                   <div className="flex items-center gap-4">
                                    {locationName}
                                    <Badge className={isLocationComplete ? (isPartialInLocation ? "bg-orange-500" : "bg-green-500") : "bg-gray-400"}>
                                        {preparedInLocation}/{itemsInLocation.length}
                                    </Badge>
                                   </div>
                                </AccordionTrigger>
                                <AccordionContent className="pt-2 space-y-2">
                                    {groupedItems[locationName].map(item => renderProductRow(item))}
                                </AccordionContent>
                            </AccordionItem>
                            )
                        })}
                    </Accordion>
                </div>
                <div className="mt-6 flex justify-end gap-2">
                    {userRole === 'Patron' ? (
                        <>
                            <Button variant="destructive" onClick={handleForceDelivery}>
                                Forcer la livraison
                            </Button>
                            <Button onClick={handleDeliveryConfirmation} disabled={!canDeliver}>
                                Livrer
                            </Button>
                        </>
                    ) : (
                        <Button onClick={handleDeliveryConfirmation} disabled={!canDeliver}>
                            Livrer
                        </Button>
                    )}
                </div>
            </main>

            {editingItem && editingItem.product &&
                <EditItemDialog
                    isOpen={!!editingItem}
                    onClose={() => setEditingItem(null)}
                    item={editingItem}
                    product={editingItem.product}
                    locations={locations}
                    onSave={handleSaveItemChanges}
                    onUpdateProductDetails={handleUpdateProductDetails}
                    onReport={handleReportItem}
                />
            }
             <ProductDetailDialog
                product={zoomedProduct}
                locations={locations}
                suppliers={[]}
                onOpenChange={() => setZoomedProduct(null)}
                onEdit={() => { if(zoomedProduct) { handleEdit(zoomedProduct); } }}
            />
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
        </div>
    );
}
