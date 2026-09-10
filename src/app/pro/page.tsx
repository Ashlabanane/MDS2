

"use client";

import { useAuth } from "@/hooks/useAuth";
import { useRouter } from "next/navigation";
import React, { useEffect, useState, useMemo, useCallback } from "react";
import { Loader2, Plus, Minus, ShoppingCart, Trash2, List, LogOut, ChevronDown, Search, History } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardFooter, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { collection, onSnapshot, addDoc, doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Product, Order, OrderItem, OrderStatus, Category, Client as ClientType } from "@/lib/types";
import { Input } from "@/components/ui/input";
import Image from "next/image";
import { ScrollArea } from "@/components/ui/scroll-area";
import { getPriceHT } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import Link from "next/link";
import { Separator } from "@/components/ui/separator";

type CartItem = {
  product: Product;
  quantity: number;
};

function ProductCard({ product, cartItem, onQuantityChange, customPrice }: { product: Product, cartItem: CartItem | undefined, onQuantityChange: (product: Product, quantity: number) => void, customPrice?: number }) {
    let price: number | undefined;

    if (customPrice !== undefined) {
        price = customPrice;
    } else if (product.isPack && product.packQuantity && product.sellingPrice) {
        price = product.sellingPrice * product.packQuantity;
    } else {
        price = product.sellingPrice;
    }
    
    return (
        <Card key={product.id} className="flex flex-col bg-white overflow-hidden group">
            <CardHeader className="p-0">
                 <Image src={product.image} alt={product.name} width={300} height={200} className="w-full h-40 object-cover transition-transform duration-300 group-hover:scale-105" />
            </CardHeader>
            <CardContent className="flex-grow p-4 flex flex-col">
                <CardTitle className="text-base h-10 leading-tight mb-2">{product.name.toUpperCase()}</CardTitle>
                {product.isPack && <Badge variant="secondary" className="mb-2 w-fit">Pack de {product.packQuantity}</Badge>}
                <div className="mt-auto">
                    <p className="text-lg font-bold text-primary">{price ? `${price.toFixed(2)} €` : 'Prix sur devis'}</p>
                    {product.isPack && <p className="text-xs text-muted-foreground -mt-1">pour le pack</p>}
                </div>
            </CardContent>
            <CardFooter className="p-4 bg-gray-50">
                {cartItem ? (
                    <div className="flex items-center gap-2 w-full">
                        <Button size="icon" variant="outline" onClick={() => onQuantityChange(product, cartItem.quantity - 1)}><Minus className="h-4 w-4"/></Button>
                        <Input type="number" value={cartItem.quantity} onChange={(e) => onQuantityChange(product, parseInt(e.target.value) || 0)} className="w-16 text-center" />
                        <Button size="icon" variant="outline" onClick={() => onQuantityChange(product, cartItem.quantity + 1)}><Plus className="h-4 w-4"/></Button>
                    </div>
                ) : (
                    <Button className="w-full" onClick={() => onQuantityChange(product, 1)}>Ajouter</Button>
                )}
            </CardFooter>
        </Card>
    );
}

function CartPopover({ cart, totals, onQuantityChange, onPlaceOrder }: { 
    cart: CartItem[], 
    totals: { totalHT: number, totalTTC: number, taxes: { [key: string]: number }},
    onQuantityChange: (product: Product, quantity: number) => void,
    onPlaceOrder: () => void,
}) {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button variant="outline" className="relative">
                    <ShoppingCart className="mr-2 h-4 w-4"/>
                    Panier
                    {cart.length > 0 && <Badge className="absolute -top-2 -right-2 h-5 w-5 p-0 flex items-center justify-center">{cart.length}</Badge>}
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80">
                <div className="grid gap-4">
                    <div className="space-y-2">
                        <h4 className="font-medium leading-none">Votre Panier</h4>
                        <p className="text-sm text-muted-foreground">Vérifiez vos articles avant de valider.</p>
                    </div>
                     <Separator />
                    {cart.length === 0 ? (
                        <p className="text-muted-foreground text-center py-4">Votre panier est vide.</p>
                    ) : (
                        <>
                            <ScrollArea className="h-64">
                                <div className="space-y-4 pr-4">
                                {cart.map(item => (
                                    <div key={item.product.id} className="flex justify-between items-start">
                                        <div>
                                            <p className="font-semibold text-sm leading-tight">{item.product.name.toUpperCase()}</p>
                                            <p className="text-xs text-muted-foreground">Qté: {item.quantity}</p>
                                        </div>
                                         <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => onQuantityChange(item.product, 0)}>
                                            <Trash2 className="h-4 w-4 text-destructive"/>
                                        </Button>
                                    </div>
                                ))}
                                </div>
                            </ScrollArea>
                             <Separator />
                             <div className="space-y-2 text-right">
                                 <p className="text-sm">Total HT: <span className="font-semibold">{totals.totalHT.toFixed(2)} €</span></p>
                                  {Object.entries(totals.taxes).map(([rate, amount]) => (
                                     <p key={rate} className="text-xs text-muted-foreground">Dont TVA {rate}%: {amount.toFixed(2)} €</p>
                                  ))}
                                 <p className="text-lg font-bold">Total TTC: <span className="text-primary">{totals.totalTTC.toFixed(2)} €</span></p>
                            </div>
                             <Separator />
                             <Button asChild><Link href="/pro/cart">Accéder au panier</Link></Button>
                             <Button onClick={onPlaceOrder}>Valider et envoyer la commande</Button>
                        </>
                    )}
                </div>
            </PopoverContent>
        </Popover>
    )
}

export default function ProPortalPage() {
  const { userRole, client, isAuthenticated, setIsAuthenticated, setClient } = useAuth();
  const router = useRouter();
  const { toast } = useToast();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [allClients, setAllClients] = useState<ClientType[]>([]);

  useEffect(() => {
    if (!isAuthenticated && (userRole !== 'Pro' && userRole !== 'Patron')) {
      router.push('/');
    }
  }, [isAuthenticated, userRole, router]);

  useEffect(() => {
    const productsUnsubscribe = onSnapshot(collection(db, "products"), (snapshot) => {
        const fetchedProducts: Product[] = [];
        snapshot.forEach(doc => {
            if (!doc.data().isStandby) {
                fetchedProducts.push({ id: doc.id, ...doc.data() } as Product);
            }
        });
        setProducts(fetchedProducts.sort((a,b) => a.name.localeCompare(b.name)));
        if (userRole !== 'Patron') {
            setIsLoading(false);
        }
    });
    
    const categoriesUnsubscribe = onSnapshot(collection(db, "categories"), (snapshot) => {
        const fetchedCategories: Category[] = [];
        snapshot.forEach(doc => fetchedCategories.push({id: doc.id, ...doc.data()} as Category));
        setCategories(fetchedCategories);
    });
    
    if (client?.id) {
        const savedCart = localStorage.getItem(`cart_${client.id}`);
        if (savedCart) {
            try {
                const parsedCart = JSON.parse(savedCart);
                setCart(parsedCart);
            } catch(e) {
                console.error("Failed to parse cart from localStorage", e);
                localStorage.removeItem(`cart_${client.id}`);
            }
        }
    }

    let clientUnsub: (() => void) | undefined;
    if (userRole === 'Patron') {
        setIsLoading(true);
        clientUnsub = onSnapshot(collection(db, "clients"), (snapshot) => {
            const fetchedClients: ClientType[] = [];
            snapshot.forEach(doc => fetchedClients.push({ id: doc.id, ...doc.data() } as ClientType));
            setAllClients(fetchedClients);
            setIsLoading(false);
        }, () => setIsLoading(false));
    }


    return () => {
        productsUnsubscribe();
        categoriesUnsubscribe();
        if (clientUnsub) {
            clientUnsub();
        }
    }
  }, [client?.id, userRole]);

  useEffect(() => {
    if (client?.id && !isLoading) {
        localStorage.setItem(`cart_${client.id}`, JSON.stringify(cart));
    }
  }, [cart, client, isLoading]);
  
  const visibleProducts = useMemo(() => {
    if (!client) return [];
    if (client.availableProductIds && client.availableProductIds.length > 0) {
        const availableIds = new Set(client.availableProductIds);
        return products.filter(p => availableIds.has(p.id));
    }
    return products;
  }, [products, client]);
  
  const mainCategories = useMemo(() => categories.filter(c => !c.parentId).sort((a,b)=>a.name.localeCompare(b.name)), [categories]);
  
  const getSubCategories = useCallback((parentId: string) => {
    return categories.filter(c => c.parentId === parentId).sort((a,b)=>a.name.localeCompare(b.name));
  }, [categories]);
  
  const getProductsForSubCategory = useCallback((subCategoryName: string) => {
    return visibleProducts.filter(p => p.subCategory === subCategoryName);
  }, [visibleProducts]);

  const handleLogout = () => {
    setIsAuthenticated(false);
    setClient(null);
    router.push('/');
  }
  
  const handleQuantityChange = (product: Product, quantity: number) => {
    setCart(currentCart => {
      const existingItem = currentCart.find(item => item.product.id === product.id);
      if (quantity <= 0) {
        return currentCart.filter(item => item.product.id !== product.id);
      }
      if (existingItem) {
        return currentCart.map(item =>
          item.product.id === product.id ? { ...item, quantity } : item
        );
      }
      return [...currentCart, { product, quantity }];
    });
  };

  const totals = useMemo(() => {
    let totalHT = 0;
    let totalTTC = 0;
    const taxes: { [key: string]: number } = {};

    cart.forEach(item => {
      const customPrice = client?.customPrices?.[item.product.id];
      const sellingPrice = customPrice !== undefined ? customPrice : (item.product.sellingPrice || 0);
      const tva = item.product.tva || '20';
      const priceHT = getPriceHT(sellingPrice, tva);

      const itemTotalTTC = sellingPrice * item.quantity;
      const itemTotalHT = priceHT * item.quantity;
      
      totalTTC += itemTotalTTC;
      totalHT += itemTotalHT;

      if (!taxes[tva]) taxes[tva] = 0;
      taxes[tva] += itemTotalTTC - itemTotalHT;
    });

    return { totalHT, totalTTC, taxes };
  }, [cart, client]);

  const filteredProducts = useMemo(() => {
    if (!searchTerm) return visibleProducts;
    return visibleProducts.filter(p => p.name.toLowerCase().includes(searchTerm.toLowerCase()));
  }, [visibleProducts, searchTerm]);

  const handlePlaceOrder = async () => {
    if (cart.length === 0 || !client) return;

    const orderItems: OrderItem[] = cart.map(item => {
       const customPrice = client?.customPrices?.[item.product.id];
       const sellingPrice = customPrice !== undefined ? customPrice : (item.product.sellingPrice || 0);
       return {
            productId: item.product.id,
            productName: item.product.name,
            originalQuantity: item.quantity,
            quantity: item.quantity, 
            orderAsUnits: !item.product.isPack, // This assumption needs to be refined
            sellingPrice: sellingPrice,
            tva: item.product.tva,
        }
    });
    
    const orderData = {
        name: `${client.name} - Commande`,
        requester: client.name,
        clientId: client.id,
        items: orderItems,
        status: 'En attente' as OrderStatus,
        date: new Date().toISOString(),
    };

    try {
        const docRef = await addDoc(collection(db, "orders"), orderData);
        await setDoc(doc(db, `orders/${docRef.id}/events`, 'created'), {
            type: 'order_placed',
            timestamp: new Date().toISOString(),
            clientName: client.name,
        });

        toast({
            title: "Commande envoyée !",
            description: "Votre commande a été transmise. Vous recevrez un devis prochainement."
        });
        setCart([]);
        localStorage.removeItem(`cart_${client.id}`);
    } catch (error) {
        console.error("Error placing order: ", error);
        toast({
            variant: "destructive",
            title: "Erreur",
            description: "Votre commande n'a pas pu être envoyée."
        });
    }
  };


  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Loader2 className="h-16 w-16 animate-spin text-primary" />
      </div>
    );
  }

  if (userRole === 'Patron' && !client) {
    return (
        <div className="min-h-screen bg-gray-50">
           <header className="sticky top-0 bg-white shadow-sm z-10">
                <div className="container mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex justify-between items-center h-16">
                         <h1 className="text-xl sm:text-2xl font-bold font-headline text-foreground">
                            Portail Pro: <span className="text-primary">Accès Patron</span>
                        </h1>
                         <Button onClick={handleLogout} variant="outline" size="icon"><LogOut className="h-4 w-4"/></Button>
                    </div>
                </div>
            </header>
            <main className="container mx-auto p-4 sm:p-6 lg:p-8">
                <Card>
                    <CardHeader>
                        <CardTitle>Sélectionner un client</CardTitle>
                        <CardDescription>
                            Veuillez sélectionner un client pour consulter son portail professionnel.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <ScrollArea className="h-96">
                            <div className="space-y-2">
                                {allClients.map(c => (
                                    <Button key={c.id} variant="outline" className="w-full justify-start" onClick={() => setClient(c)}>
                                        {c.name}
                                    </Button>
                                ))}
                            </div>
                        </ScrollArea>
                    </CardContent>
                </Card>
            </main>
        </div>
    );
  }

  if (!client) {
     return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Card className="p-4">
          <CardHeader>
            <CardTitle>Erreur</CardTitle>
            <CardDescription>Aucun client n'est associé à ce compte.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button onClick={handleLogout}>Se déconnecter</Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
       <header className="sticky top-0 bg-white shadow-sm z-10">
            <div className="container mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex justify-between items-center h-16">
                    <h1 className="text-xl sm:text-2xl font-bold font-headline text-foreground">
                        Portail Pro: <span className="text-primary">{client.name}</span>
                        {userRole === 'Patron' && <Button variant="link" onClick={() => setClient(null)}>(Changer)</Button>}
                    </h1>
                     <div className="flex items-center gap-4">
                        <Button variant="outline" asChild>
                            <Link href="/pro/orders">
                                <History className="mr-2 h-4 w-4" />
                                Mes commandes
                            </Link>
                        </Button>
                        <CartPopover cart={cart} totals={totals} onQuantityChange={handleQuantityChange} onPlaceOrder={handlePlaceOrder} />
                        <Button onClick={handleLogout} variant="outline" size="icon"><LogOut className="h-4 w-4"/></Button>
                    </div>
                </div>
            </div>
        </header>
        
        <main className="container mx-auto p-4 sm:p-6 lg:p-8">
            <div className="relative mb-6">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                <Input 
                    placeholder="Rechercher un produit..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="pl-10 bg-white"
                />
            </div>
            
            <ScrollArea className="h-[calc(100vh-220px)]">
                {searchTerm ? (
                     <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-6 pr-4">
                        {filteredProducts.map(product => {
                            const cartItem = cart.find(item => item.product.id === product.id);
                            const customPrice = client?.customPrices?.[product.id];
                            return <ProductCard key={product.id} product={product} cartItem={cartItem} onQuantityChange={handleQuantityChange} customPrice={customPrice} />
                        })}
                    </div>
                ) : (
                    <div className="space-y-8 pr-4">
                        {mainCategories.map(mainCat => {
                            const subCategories = getSubCategories(mainCat.id);
                            const hasVisibleProducts = subCategories.some(subCat => getProductsForSubCategory(subCat.name).length > 0);
                            if (!hasVisibleProducts) return null;
                            
                            return (
                                <Collapsible key={mainCat.id} defaultOpen={true}>
                                    <CollapsibleTrigger className="w-full">
                                        <div className="flex items-center justify-between pb-4 border-b">
                                            <h2 className="text-2xl font-bold">{mainCat.name}</h2>
                                            <ChevronDown className="h-6 w-6 transition-transform duration-200 group-data-[state=open]:rotate-180" />
                                        </div>
                                    </CollapsibleTrigger>
                                    <CollapsibleContent className="pt-6 space-y-8">
                                        {subCategories.map(subCat => {
                                            const productsInSubCat = getProductsForSubCategory(subCat.name);
                                            if (productsInSubCat.length === 0) return null;
                                            return (
                                                <Collapsible key={subCat.id} defaultOpen={true}>
                                                     <CollapsibleTrigger className="w-full">
                                                        <div className="flex items-center justify-between pb-2 border-b">
                                                            <h3 className="text-xl font-semibold text-muted-foreground">{subCat.name}</h3>
                                                            <ChevronDown className="h-5 w-5 transition-transform duration-200 group-data-[state=open]:rotate-180" />
                                                        </div>
                                                    </CollapsibleTrigger>
                                                    <CollapsibleContent className="pt-4">
                                                        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-6">
                                                            {productsInSubCat.map(product => {
                                                                const cartItem = cart.find(item => item.product.id === product.id);
                                                                const customPrice = client?.customPrices?.[product.id];
                                                                return <ProductCard key={product.id} product={product} cartItem={cartItem} onQuantityChange={handleQuantityChange} customPrice={customPrice} />
                                                            })}
                                                        </div>
                                                    </CollapsibleContent>
                                                </Collapsible>
                                            )
                                        })}
                                    </CollapsibleContent>
                                </Collapsible>
                            )
                        })}
                    </div>
                )}
            </ScrollArea>
        </main>
    </div>
  );
}
