
"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import dynamic from 'next/dynamic';
import { collection, addDoc, updateDoc, deleteDoc, doc, writeBatch, query, where, getDocs, DocumentData, runTransaction, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Product, Order, OrderStatus, OrderItem, Category, Location, Supplier, Rayon, Reception, ReceptionStatus, ReceptionItem, HistoryEntry, UserRole, Client, StockAlert } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { Loader2 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import UserRoleSwitcher from "../auth/UserRoleSwitcher";
import { cn, calculateMargin, getPriceHT } from "@/lib/utils";
import { useDebounce } from "@/hooks/use-debounce";
import jsPDF from "jspdf";
import "jspdf-autotable";
import JsBarcode from "jsbarcode";
import AlertsTab from '../alerts/AlertsTab';
import { useSearchParams } from "next/navigation";


const LoadingComponent = () => (
    <div className="flex items-center justify-center min-h-[50vh]">
      <Loader2 className="h-16 w-16 animate-spin text-primary" />
    </div>
);

const LOW_STOCK_THRESHOLD = 5;

const createRestockAlertData = (product: Product, creator: UserRole | null | undefined) => ({
    name: `Retour en stock: ${product.name}`,
    date: new Date().toISOString(),
    creator: creator || 'Patron',
    status: 'Ouvert' as const,
    items: [{ productId: product.id, productName: product.name }],
});

const ProductList = dynamic(() => import('@/components/products/ProductList'), { loading: () => <LoadingComponent /> });
const OrderList = dynamic(() => import('@/components/orders/OrderList'), { loading: () => <LoadingComponent /> });
const ManagementTabs = dynamic(() => import('@/components/management/ManagementTabs'), { loading: () => <LoadingComponent /> });
const ReceptionList = dynamic(() => import('../reception/ReceptionList'), { loading: () => <LoadingComponent /> });


const getCollectionData = async <T extends {id: string}>(collectionName: string, setData: (data: T[]) => void) => {
    try {
        const q = query(collection(db, collectionName));
        const querySnapshot = await getDocs(q);
        const data: T[] = [];
        querySnapshot.forEach((doc) => {
            data.push({ id: doc.id, ...doc.data() } as T);
        });
        setData(data);
    } catch (error) {
        console.error(`Error fetching ${collectionName}:`, error);
    }
};


const logHistory = async (user: UserRole, action: HistoryEntry['action'], itemId: string, details: string) => {
    try {
        await addDoc(collection(db, "history"), {
            date: new Date().toISOString(),
            user,
            action,
            itemId,
            details,
        });
    } catch (error) {
        console.error("Error logging history:", error);
    }
};


function DashboardComponent({ clientsFromLogin }: { clientsFromLogin: Client[] }) {
    const [products, setProducts] = useState<Product[]>([]);
    const [orders, setOrders] = useState<Order[]>([]);
    const [receptions, setReceptions] = useState<Reception[]>([]);
    const [history, setHistory] = useState<HistoryEntry[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [locations, setLocations] = useState<Location[]>([]);
    const [suppliers, setSuppliers] = useState<Supplier[]>([]);
    const [rayons, setRayons] = useState<Rayon[]>([]);
    const [clients, setClients] = useState<Client[]>(clientsFromLogin);
    const [stockAlerts, setStockAlerts] = useState<StockAlert[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const { userRole } = useAuth();
    const searchParams = useSearchParams();

    useEffect(() => {
        setClients(clientsFromLogin);
    }, [clientsFromLogin]);
    
    const fetchStaticData = useCallback(async () => {
        try {
            await Promise.all([
                getCollectionData<Category>("categories", (data) => setCategories(data.sort((a, b) => a.name.localeCompare(b.name)))),
                getCollectionData<Location>("locations", (data) => setLocations(data.sort((a, b) => a.name.localeCompare(b.name)))),
                getCollectionData<Supplier>("suppliers", (data) => setSuppliers(data.sort((a, b) => a.name.localeCompare(b.name)))),
                getCollectionData<Rayon>("rayons", (data) => setRayons(data.sort((a, b) => a.name.localeCompare(b.name)))),
                getCollectionData<HistoryEntry>("history", (data) => setHistory(data.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()))),
            ]);
        } catch (error) {
            console.error("Error during static data fetch:", error);
        }
    }, []);

    useEffect(() => {
        const subscriptions: (() => void)[] = [];
        
        const setupSubscription = (collectionName: string, setter: React.Dispatch<React.SetStateAction<any[]>>, sortFn?: (a: any, b: any) => number) => {
            const q = query(collection(db, collectionName));
            const unsubscribe = onSnapshot(q, (snapshot) => {
                const data: any[] = [];
                snapshot.forEach(doc => data.push({ id: doc.id, ...doc.data() }));
                setter(sortFn ? data.sort(sortFn) : data);
            }, (error) => {
                console.error(`Error fetching ${collectionName}:`, error);
            });
            return unsubscribe;
        }

        subscriptions.push(setupSubscription('products', setProducts, (a, b) => a.name.localeCompare(b.name)));
        subscriptions.push(setupSubscription('orders', setOrders, (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
        subscriptions.push(setupSubscription('receptions', setReceptions, (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
        subscriptions.push(setupSubscription('stockAlerts', setStockAlerts, (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));


        fetchStaticData().finally(() => setIsLoading(false));

        return () => {
            subscriptions.forEach(unsub => unsub());
        }
    }, [fetchStaticData]);

    const handleAddProduct = useCallback(async (productData: Omit<Product, 'id' | 'image' | 'stock'>, newImage?: string, initialStock: number = 0): Promise<Product | undefined> => {
        try {
            const margin = calculateMargin(productData.sellingPrice, productData.purchasePrice, productData.tva);
            const productToAdd: Omit<Product, 'id'> = {
                ...productData,
                stock: initialStock,
                image: newImage || `https://picsum.photos/400/400?random=${Date.now()}`,
                margin: isNaN(margin) ? undefined : margin,
            };
    
            const cleanedProductData: Partial<typeof productToAdd> = { ...productToAdd };

            Object.keys(cleanedProductData).forEach(key => {
                const typedKey = key as keyof typeof cleanedProductData;
                const value = cleanedProductData[typedKey];
                if (value === undefined || value === null || value === '') {
                    delete cleanedProductData[typedKey];
                }
            });
            
            const docRef = await addDoc(collection(db, "products"), cleanedProductData);
            const newProduct = { ...cleanedProductData, id: docRef.id } as Product;
            // No need for local state update, onSnapshot will handle it.
            if (userRole && newProduct.stock > 0) {
                 await logHistory(userRole, 'stock_update', docRef.id, `Produit "${newProduct.name.toUpperCase()}" créé avec un stock initial de ${newProduct.stock}.`);
            }
            return newProduct;
    
        } catch (error) {
            console.error("Error adding product: ", error);
            return undefined;
        }
    }, [userRole]);
    
    const handleUpdateProduct = useCallback(async (updatedProduct: Product, newImage?: string) => {
        try {
            const productRef = doc(db, "products", updatedProduct.id);
            const existingProduct = products.find(product => product.id === updatedProduct.id);
            const { id, ...productData } = updatedProduct;
            
            const margin = calculateMargin(productData.sellingPrice, productData.purchasePrice, productData.tva);
            const cleanedProductData: Partial<Product> = { ...productData, margin: isNaN(margin) ? undefined : margin };
            
            if (newImage) {
                cleanedProductData.image = newImage;
            }

            Object.keys(cleanedProductData).forEach(key => {
                const typedKey = key as keyof typeof cleanedProductData;
                if (cleanedProductData[typedKey] === undefined || cleanedProductData[typedKey] === null) {
                    delete cleanedProductData[typedKey];
                }
            });

            await updateDoc(productRef, cleanedProductData);
            if (existingProduct && existingProduct.stock < LOW_STOCK_THRESHOLD && updatedProduct.stock > existingProduct.stock) {
                await addDoc(collection(db, 'stockAlerts'), createRestockAlertData(updatedProduct, userRole));
            }
            // No need for local state update, onSnapshot will handle it.
        } catch (error)
        {
            console.error("Error updating product: ", error);
        }
    }, [products, userRole]);

    const handleDeleteProduct = useCallback(async (productId: string) => {
        try {
            await deleteDoc(doc(db, "products", productId));
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error deleting product: ", error);
        }
    }, []);

    const handleAddOrder = useCallback(async (items: (Omit<OrderItem, 'quantity'> & {productName?: string, quantity?: number})[], status: OrderStatus, orderToUpdate?: Order, name?: string) => {
        const newOrderItems: OrderItem[] = items.map(item => {
            const product = products.find(p => p.id === item.productId);
            
            const baseItem: Partial<OrderItem> = {
                productId: item.productId,
                productName: item.productName || product?.name.toUpperCase() || 'PRODUIT INCONNU',
                originalQuantity: item.originalQuantity,
                orderAsUnits: item.orderAsUnits,
            }

            if(item.sellingPrice !== undefined) {
                baseItem.sellingPrice = item.sellingPrice;
            } else if (product?.sellingPrice) {
                 baseItem.sellingPrice = product.sellingPrice;
            }

            if(item.tva !== undefined) {
                baseItem.tva = item.tva;
            } else if(product?.tva) {
                baseItem.tva = product.tva;
            }
            
            if (item.deliveredQuantity !== undefined) {
                baseItem.deliveredQuantity = item.deliveredQuantity;
            }

            const cleanedItem = { ...baseItem };
            Object.keys(cleanedItem).forEach(key => {
               const typedKey = key as keyof typeof cleanedItem;
               if (cleanedItem[typedKey] === undefined) delete cleanedItem[typedKey];
            });

            return cleanedItem as OrderItem;
        });

        const orderData: Partial<Omit<Order, 'id'>> = {
            requester: userRole,
            items: newOrderItems,
            status: status,
        };

        if (name) {
            orderData.name = name;
        }

        if (status === 'Validé') {
            orderData.validationDate = new Date().toISOString();
        }

        const saveOrder = async () => {
            try {
                if (orderToUpdate) {
                    const orderRef = doc(db, "orders", orderToUpdate.id);
                    const cleanedData: {[key: string]: any} = { ...orderData };
                    Object.keys(cleanedData).forEach(key => {
                        if (cleanedData[key] === undefined) delete cleanedData[key];
                    });
                    await updateDoc(orderRef, cleanedData);
                    // No need for local state update, onSnapshot will handle it.
                } else {
                    const fullOrderData = {...orderData, date: new Date().toISOString()} as Omit<Order, 'id'>;
                    await addDoc(collection(db, "orders"), fullOrderData);
                    // No need for local state update, onSnapshot will handle it.
                }
            } catch (error) {
                console.error("Error saving order: ", error);
            }
        };

        await saveOrder();

    }, [userRole, products]);

    const handleUpdateOrderItems = useCallback(async (orderId: string, items: OrderItem[]) => {
        try {
            const orderRef = doc(db, 'orders', orderId);
            const cleanedItems = items.map(item => {
                const cleanItem: { [key: string]: any } = { ...item };
                Object.keys(cleanItem).forEach(key => {
                    if (cleanItem[key] === undefined) {
                        delete cleanItem[key];
                    }
                });
                return cleanItem as OrderItem;
            });
            await updateDoc(orderRef, { items: cleanedItems });
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error('Error updating order items:', error);
        }
    }, []);

    const handleStatusChange = useCallback(async (orderId: string, status: OrderStatus) => {
        try {
            const orderRef = doc(db, "orders", orderId);
            const updateData: {status: OrderStatus, validationDate?: string} = { status };
            if (status === 'Validé') {
                updateData.validationDate = new Date().toISOString();
            }
            await updateDoc(orderRef, updateData);
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error updating order status: ", error);
        }
    }, []);

    const handleUpdateOrderDetails = useCallback(async (order: Order, items: OrderItem[]) => {
        try {
            await runTransaction(db, async (transaction) => {
                const orderRef = doc(db, "orders", order.id);
                
                const productRefs = items.map(item => doc(db, "products", item.productId));
                const productDocs = await Promise.all(productRefs.map(ref => transaction.get(ref)));
                
                let isPartial = false;
                const updatedItems = items.map((item, index) => {
                    const productDoc = productDocs[index];
                    if (!productDoc.exists()) return item;
                    
                    const productData = productDoc.data() as Product;
                    const deliveredQty = item.deliveredQuantity !== undefined 
                        ? item.deliveredQuantity 
                        : (productData.stock > 0 ? item.originalQuantity : 0);

                    if (deliveredQty < item.originalQuantity) {
                        isPartial = true;
                    }
                    return {
                        ...item,
                        deliveredQuantity: deliveredQty,
                    };
                });
                
                if (order.status !== "Livré") {
                    for (let i = 0; i < updatedItems.length; i++) {
                        const item = updatedItems[i];
                        const productDoc = productDocs[i];
                        const productRef = productRefs[i];
                        
                        if (productDoc.exists()) {
                            const productData = productDoc.data() as Product;
                            const currentStock = productData.stock || 0;
                            const deliveredQty = item.deliveredQuantity ?? item.originalQuantity;
                            
                            let quantityToDecrement: number;
                            if (productData.isPack && !item.orderAsUnits) {
                                // Commande par pack, décrémenter le nombre de packs
                                quantityToDecrement = deliveredQty;
                            } else if (productData.isPack && item.orderAsUnits) {
                                // Commande à l'unité d'un pack, décrémenter une fraction de pack
                                quantityToDecrement = deliveredQty / (productData.packQuantity || 1);
                            } else {
                                // Commande à l'unité d'un produit simple
                                quantityToDecrement = deliveredQty;
                            }
    
                            const newStock = Math.max(0, currentStock - quantityToDecrement);
                            transaction.update(productRef, { stock: newStock });
                        }
                    }
                }
    
                const newStatus = "Livré";
                const cleanedUpdatedItems = updatedItems.map(item => {
                    const cleanItem: { [key: string]: any } = { ...item };
                    Object.keys(cleanItem).forEach(key => {
                        if (cleanItem[key] === undefined) {
                            delete cleanItem[key];
                        }
                    });
                    return cleanItem as OrderItem;
                });

                transaction.update(orderRef, {
                    items: cleanedUpdatedItems,
                    isPartial: isPartial,
                    status: newStatus
                });
            });
    
            await fetchStaticData();
        } catch (error) {
            console.error("Error updating order details:", error);
        }
    }, [fetchStaticData]);

    const handleManageGeneric = useCallback((
        action: 'add' | 'delete' | 'update' | 'updateGroups',
        collectionName: 'categories' | 'locations' | 'suppliers' | 'rayons' | 'clients',
        data: any
    ) => {
        const type = collectionName.slice(0, -1);
        const performAction = async () => {
            try {
                const batch = writeBatch(db);

                if (action === 'add') {
                    if(collectionName === 'clients' || collectionName === 'locations') {
                        await addDoc(collection(db, collectionName), data);
                    } else {
                        const { name, parentId } = data;
                        if (!name) throw new Error("Name is required");
                        const payload: DocumentData = { name };
                        if (parentId !== undefined) payload.parentId = parentId;
                        await addDoc(collection(db, collectionName), payload);
                    }

                } else if (action === 'update') {
                    const { id, ...updateData } = data;
                    if (!id) throw new Error("ID is required");
                    
                    if(collectionName === 'categories') {
                        const oldItem = categories.find(c => c.id === id);
                        if(oldItem) {
                            const oldName = oldItem.name;
                            const fieldToUpdate = oldItem.parentId ? 'subCategory' : 'category';
                            const q = query(collection(db, "products"), where(fieldToUpdate, "==", oldName));
                            const productsToUpdateSnap = await getDocs(q);
                            productsToUpdateSnap.forEach(p => batch.update(doc(db, "products", p.id), { [fieldToUpdate]: updateData.name }));
                        }
                    }
                    
                    batch.update(doc(db, collectionName, id), updateData);
                    await batch.commit();


                } else if (action === 'delete') {
                    const { id } = data;
                    if (!id) throw new Error("ID is required");
                    
                    let idsToDelete = [id];

                    if (collectionName === 'categories') {
                        const categoryToDelete = categories.find(c => c.id === id);
                        if (!categoryToDelete) return;
                        if (!categoryToDelete.parentId) { // Main category
                            const subCats = categories.filter(sc => sc.parentId === id);
                            subCats.forEach(subCat => {
                                batch.delete(doc(db, "categories", subCat.id));
                                idsToDelete.push(subCat.id);
                            });
                            const q = query(collection(db, "products"), where("category", "==", categoryToDelete.name));
                            const productsToUpdateSnap = await getDocs(q);
                            productsToUpdateSnap.forEach(p => batch.update(doc(db, "products", p.id), { category: "Non classé", subCategory: "" }));
                        } else { // Sub-category
                            const q = query(collection(db, "products"), where("subCategory", "==", categoryToDelete.name));
                            const productsToUpdateSnap = await getDocs(q);
                            productsToUpdateSnap.forEach(p => batch.update(doc(db, "products", p.id), { subCategory: "" }));
                        }
                    } else if (collectionName !== 'clients') {
                        let fieldToReset: string | null = null;
                        let valueToReset: any = "";
                        switch(collectionName) {
                            case 'locations': fieldToReset = 'locationId'; break;
                            case 'suppliers': fieldToReset = 'supplierId'; break;
                            case 'rayons': fieldToReset = 'rayonId'; break;
                            default: break; // Should not happen for clients
                        }

                        if(fieldToReset) {
                            const q = query(collection(db, "products"), where(fieldToReset, "==", id));
                            const productsToUpdateSnap = await getDocs(q);
                            productsToUpdateSnap.forEach(p => batch.update(doc(db, "products", p.id), { [fieldToReset as string]: valueToReset }));
                        }
                    }

                    batch.delete(doc(db, collectionName, id));
                    await batch.commit();


                } else if (action === 'updateGroups') {
                    const { id, groups } = data;
                    if (!id) throw new Error("ID is required for updating groups");
                    batch.update(doc(db, "locations", id), { groups });
                    await batch.commit();
                }


            } catch (error) {
                console.error(`Error managing ${type}:`, error);
            }
        }
        performAction();
    }, [categories]);


     const handleUpdateStock = useCallback(async (productId: string, newStock: number, dlc?: string) => {
        try {
            const productRef = doc(db, "products", productId);
            const product = products.find(p => p.id === productId);
            if(!product) return;

            const dataToUpdate: {stock: number, dlc?: string} = { stock: newStock };
            if (dlc !== undefined) {
                dataToUpdate.dlc = dlc;
                if(userRole && product.dlc !== dlc) await logHistory(userRole, 'dlc_update', productId, `DLC de "${product.name.toUpperCase()}" mise à jour.`);
            }
             if(userRole && product.stock !== newStock) {
                 await logHistory(userRole, 'stock_update', productId, `Stock de "${product.name.toUpperCase()}" mis à jour de ${product.stock} à ${newStock}.`);
             }
            await updateDoc(productRef, dataToUpdate);
            if (product.stock < LOW_STOCK_THRESHOLD && newStock > product.stock) {
                await addDoc(collection(db, 'stockAlerts'), createRestockAlertData(product, userRole));
            }
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error updating stock: ", error);
        }
    }, [products, userRole]);
    
     const handleUpdateProductDetails = useCallback(async (productId: string, updates: Partial<Product>) => {
        try {
            const productRef = doc(db, "products", productId);
            const cleanedUpdates: { [key: string]: any } = { ...updates };
            Object.keys(cleanedUpdates).forEach(key => {
                if (cleanedUpdates[key] === undefined) {
                    delete cleanedUpdates[key];
                }
            });
            await updateDoc(productRef, cleanedUpdates);
        } catch(e) {
            console.error("Error updating product details:", e);
        }
     }, []);

    const handleUpdateOrderNote = useCallback(async (orderId: string, newNote: string) => {
        const orderRef = doc(db, "orders", orderId);
        await updateDoc(orderRef, { note: newNote });
        // No need for local state update, onSnapshot will handle it.
    }, []);

    const handleUpdateOrderName = useCallback(async (orderId: string, newName: string) => {
        const orderRef = doc(db, "orders", orderId);
        await updateDoc(orderRef, { name: newName });
        // No need for local state update, onSnapshot will handle it.
    }, []);

    const handleAcknowledgePartial = useCallback(async (orderId: string) => {
        const orderRef = doc(db, "orders", orderId);
        await updateDoc(orderRef, { isAcknowledged: true });
        // No need for local state update, onSnapshot will handle it.
    }, []);
    
    const handleDeleteOldOrders = useCallback(async () => {
        const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
        const q = query(collection(db, "orders"), where("status", "==", "Livré"), where("date", "<=", twoWeeksAgo));
        
        try {
            const snapshot = await getDocs(q);
            if (snapshot.empty) {
                return;
            }
            const batch = writeBatch(db);
            snapshot.forEach(doc => {
                batch.delete(doc.ref);
            });
            await batch.commit();
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error deleting old orders: ", error);
        }
    }, []);

    const handleDeleteRefusedOrder = useCallback(async (orderId: string) => {
        try {
            await deleteDoc(doc(db, "orders", orderId));
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error deleting refused order: ", error);
        }
    }, []);

    const handleDemandProduct = useCallback(async (product: Product, quantity: number) => {
        if (!product.supplierId) {
            console.error("Product has no supplier ID");
            return;
        }
        
        const supplier = suppliers.find(s => s.id === product.supplierId);
        if (!supplier) {
            console.error("Supplier not found for product");
            return;
        }

        const demandName = `Demande ${supplier.name}`;
        const q = query(collection(db, "receptions"), where("status", "==", "Demande"), where("name", "==", demandName));
        const querySnapshot = await getDocs(q);

        const newReceptionItem: ReceptionItem = {
            productId: product.id,
            productName: product.name.toUpperCase(),
            quantity: quantity,
        };

        if (!querySnapshot.empty) {
            const receptionDoc = querySnapshot.docs[0];
            const existingReception = receptionDoc.data() as Reception;
            const existingItemIndex = existingReception.items.findIndex(item => item.productId === product.id);

            let newItems;
            if (existingItemIndex > -1) {
                newItems = [...existingReception.items];
                newItems[existingItemIndex].quantity += quantity;
            } else {
                newItems = [...existingReception.items, newReceptionItem];
            }
            await updateDoc(receptionDoc.ref, { items: newItems });
        } else {
            const newReception: Partial<Reception> = {
                name: demandName,
                creator: userRole,
                status: 'Demande',
                date: new Date().toISOString(),
                items: [newReceptionItem],
            };
            await addDoc(collection(db, "receptions"), newReception);
        }
    }, [suppliers, userRole]);

    const handlePriceValidation = useCallback(async (reception: Reception) => {
        try {
            const itemsWithPriceUpdates: { item: ReceptionItem, updatedProduct: Product, originalProduct?: Product, isNew: boolean }[] = [];
            
            reception.items.forEach(item => {
                const originalProduct = products.find(p => p.id === item.productId);
                
                if (!originalProduct) {
                     const tempNewProduct: Product = {
                        id: item.productId, name: item.productName.toUpperCase(),
                        purchasePrice: item.purchasePrice, sellingPrice: item.sellingPrice,
                        tva: '20', category: '', stock: 0, image: '', isPack: false 
                     };
                      const margin = calculateMargin(item.sellingPrice, item.purchasePrice, tempNewProduct.tva);
                      itemsWithPriceUpdates.push({ item, updatedProduct: { ...tempNewProduct, margin }, isNew: true });
                    return;
                }
        
                 const hasPurchasePriceChanged = item.purchasePrice !== undefined;
                 const hasNewSellingPrice = item.sellingPrice !== undefined;

                if (hasPurchasePriceChanged || hasNewSellingPrice) {
                    const updatedProduct: Product = { ...originalProduct,
                        purchasePrice: item.purchasePrice !== undefined ? item.purchasePrice : originalProduct.purchasePrice,
                        sellingPrice: item.sellingPrice !== undefined ? item.sellingPrice : originalProduct.sellingPrice,
                    };
                    updatedProduct.margin = calculateMargin(updatedProduct.sellingPrice, updatedProduct.purchasePrice, updatedProduct.tva);
                    itemsWithPriceUpdates.push({ item, updatedProduct, originalProduct, isNew: false });
                }
            });

            if (itemsWithPriceUpdates.length > 0) {
                const docPDF = new jsPDF();
                const firstProduct = products.find(p => p.id === reception.items[0]?.productId);
                const supplierName = firstProduct ? suppliers.find(s => s.id === firstProduct.supplierId)?.name || 'Fournisseur non spécifié' : 'Fournisseur non spécifié';

                const priceChangedProducts = itemsWithPriceUpdates.filter(p => !p.isNew);
                const newProducts = itemsWithPriceUpdates.filter(p => p.isNew);

                const resolveSupplierName = (productId?: string, fallbackProduct?: Product) => {
                    const productFromState = productId ? products.find(p => p.id === productId) : undefined;
                    const supplierId = productFromState?.supplierId ?? fallbackProduct?.supplierId;
                    if (!supplierId) return "Fournisseur non spécifié";
                    return suppliers.find(s => s.id === supplierId)?.name || "Fournisseur non spécifié";
                };

                if (priceChangedProducts.length > 0) {
                    docPDF.text("Changements de Prix - Réception #" + reception.id.slice(0, 5), 14, 15);
                    docPDF.setFontSize(12);
                    docPDF.text(`Fournisseur principal: ${supplierName}`, 14, 22);
                    docPDF.text(`Date de réception: ${new Date(reception.date).toLocaleDateString()}`, 14, 29);
                    (docPDF as any).autoTable({
                        startY: 37,
                        head: [['Produit', 'Fournisseur', 'PA HT', 'PV TTC', 'Marge', 'Code-barres']],
                        body: priceChangedProducts.map(({ updatedProduct, originalProduct }) => [
                            updatedProduct.name.toUpperCase(),
                            resolveSupplierName(updatedProduct.id, originalProduct),
                            updatedProduct.purchasePrice?.toFixed(2) ?? 'N/A',
                            updatedProduct.sellingPrice?.toFixed(2) ?? 'N/A',
                            updatedProduct.margin?.toFixed(2) ? `${updatedProduct.margin.toFixed(2)}%` : 'N/A',
                            updatedProduct.barcode1 || '',
                        ]),
                        columnStyles: {
                            0: { cellWidth: 40 },
                        },
                        didDrawCell: (data: any) => {
                            if (data.section === 'body' && data.column.index === 5) {
                                const barcodeValue = data.cell.raw;
                                if (barcodeValue) {
                                    const canvas = document.createElement('canvas');
                                    try {
                                        JsBarcode(canvas, barcodeValue, {
                                            format: "CODE128",
                                            height: 40,
                                            width: 1.5,
                                            displayValue: true,
                                            fontSize: 12,
                                            margin: 0,
                                        });
                                        const barcodeDataUrl = canvas.toDataURL("image/png");
                                        docPDF.addImage(barcodeDataUrl, 'PNG', data.cell.x + 2, data.cell.y + 2, data.cell.width - 4, data.cell.height - 4);
                                    } catch (e) {
                                        console.error('Barcode generation error:', e);
                                        docPDF.text(String(barcodeValue), data.cell.x + data.cell.width / 2, data.cell.y + data.cell.height / 2, { align: 'center', baseline: 'middle' });
                                    }
                                }
                            }
                        },
                    });
                }

                if (newProducts.length > 0) {
                    if (priceChangedProducts.length > 0) docPDF.addPage();
                    docPDF.text("Nouveaux Produits - Réception #" + reception.id.slice(0, 5), 14, 15);
                    docPDF.setFontSize(12);
                    docPDF.text(`Fournisseur: ${supplierName}`, 14, 22);
                    docPDF.text(`Date de réception: ${new Date(reception.date).toLocaleDateString()}`, 14, 29);
                    (docPDF as any).autoTable({
                        startY: 37,
                        head: [['Produit', 'Fournisseur', 'PA HT', 'PV TTC', 'Marge', 'Code-barres']],
                        body: newProducts.map(({ updatedProduct }) => [
                            updatedProduct.name.toUpperCase(),
                            resolveSupplierName(updatedProduct.id, updatedProduct),
                            updatedProduct.purchasePrice?.toFixed(2) ?? 'N/A',
                            updatedProduct.sellingPrice?.toFixed(2) ?? 'N/A',
                            updatedProduct.margin?.toFixed(2) ? `${updatedProduct.margin.toFixed(2)}%` : 'N/A',
                            updatedProduct.barcode1 || '',
                        ]),
                         columnStyles: {
                            0: { cellWidth: 50 },
                        },
                        didDrawCell: (data: any) => {
                            if (data.section === 'body' && data.column.index === 5) {
                                const barcodeValue = data.cell.raw;
                                if (barcodeValue) {
                                    const canvas = document.createElement('canvas');
                                    try {
                                        JsBarcode(canvas, barcodeValue, {
                                            format: "CODE128",
                                            height: 40,
                                            width: 1.5,
                                            displayValue: true,
                                            fontSize: 12,
                                            margin: 0,
                                        });
                                        const barcodeDataUrl = canvas.toDataURL("image/png");
                                        docPDF.addImage(barcodeDataUrl, 'PNG', data.cell.x + 2, data.cell.y + 2, data.cell.width - 4, data.cell.height - 4);
                                    } catch (e) {
                                        console.error('Barcode generation error:', e);
                                        docPDF.text(String(barcodeValue), data.cell.x + data.cell.width / 2, data.cell.y + data.cell.height / 2, { align: 'center', baseline: 'middle' });
                                    }
                                }
                            }
                        },
                    });
                }
                
                docPDF.save(`reception_${reception.id.slice(0, 5)}_prix.pdf`);
            }
            
            const batch = writeBatch(db);
            itemsWithPriceUpdates.forEach(({ updatedProduct, isNew }) => {
                if (!isNew) {
                    const { id, ...productData } = updatedProduct;
                    batch.update(doc(db, "products", id), productData);
                }
            });
            batch.update(doc(db, "receptions", reception.id), { status: 'Préparation' });
            await batch.commit();

            if (userRole) await logHistory(userRole, 'reception', reception.id, `Prix de la réception validés. ${itemsWithPriceUpdates.length} produits affectés.`);
            
            // No need for local state update, onSnapshot will handle it.

        } catch (error) {
            console.error("Error validating reception prices: ", error);
        }
    }, [userRole, suppliers, products]);
    
    const handleAddReception = useCallback(async (items: ReceptionItem[], status: ReceptionStatus, receptionToUpdate?: Reception, name?: string, note?: string) => {
        const batch = writeBatch(db);
        const cleanedItems = items.map(item => {
            const cleanedItem: Partial<ReceptionItem> = { ...item };
            Object.keys(cleanedItem).forEach(key => {
                const typedKey = key as keyof ReceptionItem;
                if (cleanedItem[typedKey] === undefined || cleanedItem[typedKey] === null) {
                    delete (cleanedItem as any)[typedKey];
                }
            });
            return cleanedItem as ReceptionItem;
        });
    
        const receptionData: Partial<Omit<Reception, 'id' | 'date'>> = {
            creator: userRole,
            items: cleanedItems,
            status: status,
        };

        if (name) {
            receptionData.name = name;
        }

        if (note) {
            receptionData.note = note;
        }
    
        let receptionRef: any;
        if (receptionToUpdate) {
            receptionRef = doc(db, "receptions", receptionToUpdate.id);
            batch.update(receptionRef, receptionData);
        } else {
            receptionRef = doc(collection(db, "receptions"));
            const fullReceptionData = { ...receptionData, date: new Date().toISOString() } as Omit<Reception, 'id'>;
            batch.set(receptionRef, fullReceptionData);
        }

        await batch.commit();

        if (status === 'Préparation') {
            const finalReception = { ...(receptionToUpdate || { id: receptionRef.id, date: new Date().toISOString() }), ...receptionData } as Reception;
            await handlePriceValidation(finalReception);
        }

        // No need for local state update, onSnapshot will handle it.
    }, [userRole, handlePriceValidation]);

    const handleFinalizeReception = useCallback(async (reception: Reception, updatedItems: ReceptionItem[]) => {
        try {
            await runTransaction(db, async (transaction) => {
                const receptionRef = doc(db, "receptions", reception.id);
    
                const productRefs = updatedItems.map(item => doc(db, "products", item.productId));
                const productDocs = await Promise.all(productRefs.map(ref => transaction.get(ref)));
    
                for (let i = 0; i < updatedItems.length; i++) {
                    const item = updatedItems[i];
                    const productDoc = productDocs[i];
                    const productRef = productRefs[i];
    
                    if (!productDoc.exists()) continue;
    
                    const productData = productDoc.data() as Product;
                    const receivedQty = item.receivedQuantity ?? 0;
    
                    const newStock = (productData.stock || 0) + receivedQty;
                    const dataToUpdate: Partial<Product> = { stock: newStock };
                    
                    const newDlc = item.dlc || productData.dlc;
                    if (newDlc) {
                        dataToUpdate.dlc = newDlc;
                    }

                    if (item.locationId) dataToUpdate.locationId = item.locationId;
                    if (item.aisle) dataToUpdate.aisle = item.aisle;
                    if (item.rack) dataToUpdate.rack = item.rack;
                    if (item.height) dataToUpdate.height = item.height;
                    
                    transaction.update(productRef, dataToUpdate);
                    if (productData.stock < LOW_STOCK_THRESHOLD && newStock > productData.stock) {
                        transaction.set(doc(collection(db, 'stockAlerts')), createRestockAlertData({ ...productData, id: item.productId } as Product, userRole));
                    }
                }
    
                let isPartial = false;
                const finalItems = updatedItems.map(item => {
                    if ((item.receivedQuantity ?? item.quantity) < item.quantity) {
                        isPartial = true;
                    }
                    const cleanItem: Partial<ReceptionItem> = { ...item };
                    Object.keys(cleanItem).forEach(key => {
                        const typedKey = key as keyof ReceptionItem;
                        if (cleanItem[typedKey] === undefined || cleanItem[typedKey] === null) {
                            delete cleanItem[typedKey];
                        }
                    });
                    return cleanItem as ReceptionItem;
                });
    
                transaction.update(receptionRef, { 
                    status: "Validé", 
                    items: finalItems, 
                    isPartial: isPartial,
                });
            });
    
            if (userRole) await logHistory(userRole, 'reception', reception.id, `Réception finalisée et stock mis à jour.`);
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error finalizing reception:", error);
        }
    }, [userRole]);

    const handleCancelReception = useCallback(async (reception: Reception) => {
        try {
            await runTransaction(db, async (transaction) => {
                const receptionRef = doc(db, "receptions", reception.id);
                transaction.update(receptionRef, { status: "En attente" });
            });
    
            if(userRole) await logHistory(userRole, 'reception', reception.id, `Réception annulée.`);
            
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error canceling reception:", error);
        }
    }, [userRole]);

    const handleReceptionStatusChange = useCallback(async (receptionId: string, status: ReceptionStatus) => {
        try {
            const receptionRef = doc(db, "receptions", receptionId);
            await updateDoc(receptionRef, { status });
        } catch (error) {
            console.error("Error updating reception status: ", error);
        }
    }, []);

    const handleUpdateReceptionItems = useCallback(async (receptionId: string, items: ReceptionItem[]) => {
        try {
            const receptionRef = doc(db, "receptions", receptionId);
            await updateDoc(receptionRef, { items });
        } catch (error) {
            console.error("Error updating reception items:", error);
        }
    }, []);


    const handleDeleteReception = useCallback(async (receptionId: string) => {
        try {
            await deleteDoc(doc(db, "receptions", receptionId));
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error deleting reception: ", error);
        }
    }, []);

    const handleUpdateProductMargin = useCallback(async (productId: string, newMargin: number) => {
        try {
            const productRef = doc(db, "products", productId);
            await updateDoc(productRef, { margin: newMargin });
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error updating product margin: ", error);
        }
    }, []);

    const handleToggleProductStandby = useCallback(async (productId: string, isStandby: boolean) => {
        try {
            const productRef = doc(db, "products", productId);
            await updateDoc(productRef, { isStandby });
            // No need for local state update, onSnapshot will handle it.
        } catch (error) {
            console.error("Error updating product standby state: ", error);
        }
    }, []);

    const handleAddToCartFromProductList = useCallback(async (productId: string, quantity: number, orderAsUnits: boolean) => {
        let cartOrders: Order[];

        if (userRole === 'Caucri') {
            cartOrders = orders.filter(o =>
                (o.status === 'Panier' || o.status === 'En attente') && o.requester === 'Caucri'
            ).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        } else {
            cartOrders = orders.filter(o =>
                o.status === 'Panier' && !o.name
            ).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        }

        let targetOrder: Order | undefined = cartOrders[0];
        let itemsToSave: (Omit<OrderItem, 'quantity'> & { productName?: string, quantity?: number })[] = [];
        let orderName: string | undefined = undefined;

        const product = products.find(p => p.id === productId);
        if (!product) return;

        if (targetOrder) {
            itemsToSave = [...targetOrder.items];
            const existingItemIndex = itemsToSave.findIndex(item => item.productId === productId && item.orderAsUnits === orderAsUnits);

            if (quantity === 0) {
                if (existingItemIndex > -1) {
                    itemsToSave.splice(existingItemIndex, 1);
                }
            } else {
                if (existingItemIndex > -1) {
                    itemsToSave[existingItemIndex] = { ...itemsToSave[existingItemIndex], originalQuantity: quantity };
                } else {
                    itemsToSave.push({
                        productId: product.id,
                        productName: product.name.toUpperCase(),
                        originalQuantity: quantity,
                        orderAsUnits,
                        sellingPrice: product.sellingPrice,
                        tva: product.tva,
                    });
                }
            }
        } else if (quantity > 0) {
            itemsToSave.push({
                productId: product.id,
                productName: product.name.toUpperCase(),
                originalQuantity: quantity,
                orderAsUnits,
                sellingPrice: product.sellingPrice,
                tva: product.tva,
            });
            if (userRole === 'Caucri') {
                const caucriOrdersCount = orders.filter(o => o.requester === 'Caucri').length;
                name = `Caucri - ${caucriOrdersCount + 1}`;
            }
        } else {
            return;
        }
        
        await handleAddOrder(itemsToSave, 'Panier', targetOrder, orderName);
    }, [orders, products, handleAddOrder, userRole]);

    const handleSaveClientCustomPrices = useCallback(async (clientId: string, newCustomPrices: { [productId: string]: number }) => {
        const client = clients.find(c => c.id === clientId);
        if (!client) return;

        const clientRef = doc(db, 'clients', clientId);
        // Merge new prices with existing custom prices
        const updatedCustomPrices = { ...(client.customPrices || {}), ...newCustomPrices };
        
        try {
            await updateDoc(clientRef, { customPrices: updatedCustomPrices });
            // No need for local state update, onSnapshot will handle it.
        } catch(e) {
            console.error("Failed to save custom prices for client:", e);
        }

    }, [clients]);

    const handleReportItem = useCallback(async (currentOrder: Order, itemToReport: OrderItem) => {
        // Find the latest, unnamed 'Panier' or 'En attente' order
        const targetOrder = orders
            .filter(o => (o.status === 'Panier' || o.status === 'En attente') && !o.name)
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];

        // 1. Remove item from current order
        const updatedCurrentOrderItems = currentOrder.items.filter(item => item.productId !== itemToReport.productId);
        await handleUpdateOrderItems(currentOrder.id, updatedCurrentOrderItems);

        // 2. Add item to target order or create a new one
        if (targetOrder) {
            const newItems = [...targetOrder.items];
            const existingItemIndex = newItems.findIndex(i => i.productId === itemToReport.productId);
            if (existingItemIndex > -1) {
                newItems[existingItemIndex].originalQuantity += itemToReport.originalQuantity;
            } else {
                newItems.push(itemToReport);
            }
            await handleUpdateOrderItems(targetOrder.id, newItems);
        } else {
            await handleAddOrder([itemToReport], 'Panier');
        }
    }, [orders, handleUpdateOrderItems, handleAddOrder]);
    
    const handleSaveStockAlert = useCallback(async (alertData: Omit<StockAlert, 'id' | 'date' | 'creator' | 'status'>, alertId?: string) => {
        try {
            if (alertId) {
                await updateDoc(doc(db, 'stockAlerts', alertId), alertData);
            } else {
                const newAlert = {
                    ...alertData,
                    date: new Date().toISOString(),
                    creator: userRole,
                    status: 'Ouvert',
                } as Omit<StockAlert, 'id'>;
                await addDoc(collection(db, 'stockAlerts'), newAlert);
            }
        } catch (error) {
            console.error("Error saving stock alert:", error);
        }
    }, [userRole]);

    const handleResolveStockAlert = useCallback(async (alertId: string, resolvedItems: { productId: string, stockMagasin: number, stockReserve: number }[]) => {
        try {
            const batch = writeBatch(db);
            
            for (const item of resolvedItems) {
                const productRef = doc(db, "products", item.productId);
                const product = products.find(p => p.id === item.productId);
                if (product) {
                    const totalStock = item.stockMagasin + item.stockReserve;
                    batch.update(productRef, {
                        stock: totalStock,
                        stockMagasin: item.stockMagasin,
                        stockReserve: item.stockReserve,
                    });
                    if (product.stock < LOW_STOCK_THRESHOLD && totalStock > product.stock) {
                        batch.set(doc(collection(db, 'stockAlerts')), createRestockAlertData(product, userRole));
                    }
                     if (userRole) {
                        const details = `Alerte de stock: M:${item.stockMagasin}, R:${item.stockReserve}.`;
                        await logHistory(userRole, 'stock_update', item.productId, details);
                    }
                }
            }
    
            const alertRef = doc(db, "stockAlerts", alertId);
            batch.update(alertRef, { status: "Fermé" });
    
            await batch.commit();
        } catch (error) {
            console.error("Error resolving stock alert:", error);
        }
    }, [products, userRole]);

    const handleDeleteStockAlert = useCallback(async (alertId: string) => {
        try {
            await deleteDoc(doc(db, "stockAlerts", alertId));
        } catch (error) {
            console.error("Error deleting stock alert:", error);
        }
    }, []);

    const demandedQuantities = useMemo(() => {
        const map = new Map<string, number>();
        const demandReceptions = receptions.filter(r => r.status === 'Demande');
        demandReceptions.forEach(reception => {
            reception.items.forEach(item => {
                map.set(item.productId, (map.get(item.productId) || 0) + item.quantity);
            });
        });
        return map;
    }, [receptions]);

    const availableTabs = useMemo(() => {
        const tabs = [
            { id: 'products', label: 'Produits', roles: ['Patron', 'Magasin', 'Dépôt', 'Caucri'] },
            { id: 'orders', label: 'Commandes', roles: ['Patron', 'Magasin', 'Dépôt', 'Caucri'] },
            { id: 'reception', label: 'Réception', roles: ['Patron', 'Dépôt', 'Caucri'] },
            { id: 'management', label: 'Gestion', roles: ['Patron'] },
        ];
        return tabs.filter(tab => tab.roles.includes(userRole));
    }, [userRole]);

    const [activeDashboardTab, setActiveDashboardTab] = useState(() => {
        const tabFromUrl = searchParams.get('tab');
        const defaultTab = availableTabs.length > 0 ? availableTabs[0].id : 'products';
        return tabFromUrl && availableTabs.some(t => t.id === tabFromUrl) ? tabFromUrl : defaultTab;
    });

    useEffect(() => {
        const tabFromUrl = searchParams.get('tab');
        if (tabFromUrl && availableTabs.some(t => t.id === tabFromUrl)) {
            setActiveDashboardTab(tabFromUrl);
        }
    }, [searchParams, availableTabs]);


    if (isLoading) {
      return (
        <div className="flex items-center justify-center min-h-screen bg-background">
          <Loader2 className="h-16 w-16 animate-spin text-primary" />
        </div>
      );
    }
    
    return (
      <div className="container mx-auto p-4 sm:p-6 lg:p-8">
        <header className="flex justify-between items-center mb-6 pb-4 border-b">
          <h1 className="text-3xl font-bold font-headline text-foreground">
            Le Monde Des Saveurs
          </h1>
          <UserRoleSwitcher />
        </header>

        <Tabs value={activeDashboardTab} onValueChange={setActiveDashboardTab} className="w-full">
           <TabsList className="inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground">
            {availableTabs.map(tab => (
                <TabsTrigger key={tab.id} value={tab.id}>{tab.label}</TabsTrigger>
            ))}
          </TabsList>
          
          <TabsContent value="products" className="mt-6">
            <ProductList 
                products={products}
                orders={orders}
                categories={categories}
                locations={locations}
                suppliers={suppliers}
                rayons={rayons}
                receptions={receptions}
                stockAlerts={stockAlerts}
                onAddProduct={handleAddProduct}
                onUpdateProduct={handleUpdateProduct}
                onDeleteProduct={handleDeleteProduct}
                onUpdateStock={handleUpdateStock}
                onUpdateProductDetails={handleUpdateProductDetails}
                onAddToCart={handleAddToCartFromProductList}
                onToggleStandby={handleToggleProductStandby}
                onDemandProduct={handleDemandProduct}
                demandedQuantities={demandedQuantities}
                onSaveStockAlert={handleSaveStockAlert}
                onResolveStockAlert={handleResolveStockAlert}
                onDeleteStockAlert={handleDeleteStockAlert}
            />
          </TabsContent>
          
          <TabsContent value="orders" className="mt-6">
              <OrderList 
                  orders={orders} 
                  products={products}
                  categories={categories}
                  locations={locations}
                  suppliers={suppliers}
                  rayons={rayons}
                  clients={clients}
                  receptions={receptions}
                  onStatusChange={handleStatusChange}
                  onAddOrder={handleAddOrder}
                  onAddReception={handleAddReception}
                  onUpdateOrderDetails={handleUpdateOrderDetails}
                  onUpdateOrderItems={handleUpdateOrderItems}
                  onUpdateOrderNote={handleUpdateOrderNote}
                  onUpdateOrderName={handleUpdateOrderName}
                  onAcknowledgePartial={handleAcknowledgePartial}
                  onDeleteOldOrders={handleDeleteOldOrders}
                  onDeleteRefusedOrder={handleDeleteRefusedOrder}
                  onAddClient={(client) => handleManageGeneric('add', 'clients', client)}
                  onUpdateProduct={handleUpdateProduct}
                  onUpdateProductMargin={handleUpdateProductMargin}
                  onDeleteProduct={handleDeleteProduct}
                  onSaveClientCustomPrices={handleSaveClientCustomPrices}
                  onReportItem={handleReportItem}
                  onDemandProduct={handleDemandProduct}
              />
          </TabsContent>

          <TabsContent value="reception" className="mt-6">
              <ReceptionList 
                  receptions={receptions}
                  products={products}
                  suppliers={suppliers}
                  locations={locations}
                  categories={categories}
                  rayons={rayons}
                  orders={orders}
                  onAddReception={handleAddReception}
                  onPriceValidation={handlePriceValidation}
                  onFinalizeReception={handleFinalizeReception}
                  onCancelReception={handleCancelReception}
                  onReceptionStatusChange={handleReceptionStatusChange}
                  onDeleteReception={handleDeleteReception}
                  onUpdateProduct={handleUpdateProduct}
                  onDeleteProduct={handleDeleteProduct}
                  onAddProduct={handleAddProduct}
                  onDemandProduct={handleDemandProduct}
                  onAddToCart={handleAddToCartFromProductList}
              />
          </TabsContent>

          <TabsContent value="management" className="mt-6">
              <ManagementTabs 
                  categories={categories}
                  locations={locations}
                  suppliers={suppliers}
                  rayons={rayons}
                  clients={clients}
                  onManage={handleManageGeneric}
                  history={history}
                  receptions={receptions}
                  products={products}
                  onUpdateProduct={handleUpdateProduct}
                  onUpdateProductDetails={handleUpdateProductDetails}
                  onDeleteProduct={handleDeleteProduct}
              />
          </TabsContent>
        </Tabs>
      </div>
    );
}

const Dashboard = React.memo(DashboardComponent);
export default Dashboard;
    

    






