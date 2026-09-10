

"use client";

import React, { useEffect, useState, useMemo } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Loader2, ArrowLeft, Trash2, Plus, Minus, Calendar as CalendarIcon, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { collection, onSnapshot, addDoc, doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Product, OrderItem, OrderStatus, Order } from "@/lib/types";
import { getPriceHT } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { fr } from 'date-fns/locale';

type CartItem = {
  product: Product;
  quantity: number;
};

export default function CartPage() {
  const { client, isAuthenticated, userRole } = useAuth();
  const router = useRouter();
  const { toast } = useToast();

  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState<Date>();

  useEffect(() => {
    if (!isAuthenticated || (userRole !== "Pro" && userRole !== "Patron")) {
      router.push("/");
    }
  }, [isAuthenticated, userRole, router]);

  useEffect(() => {
    const productsUnsubscribe = onSnapshot(collection(db, "products"), (snapshot) => {
      const fetchedProducts: Product[] = [];
      snapshot.forEach((doc) => {
        if (!doc.data().isStandby) {
          fetchedProducts.push({ id: doc.id, ...doc.data() } as Product);
        }
      });
      setProducts(fetchedProducts);
      setIsLoading(false);
    });

    if (client?.id) {
      const savedCart = localStorage.getItem(`cart_${client.id}`);
      if (savedCart) {
        try {
          const parsedCart = JSON.parse(savedCart);
          setCart(parsedCart);
        } catch (e) {
          console.error("Failed to parse cart from localStorage", e);
          localStorage.removeItem(`cart_${client.id}`);
        }
      }
    } else {
        setIsLoading(false);
    }

    return () => productsUnsubscribe();
  }, [client]);

  useEffect(() => {
    if (client?.id && !isLoading) {
      localStorage.setItem(`cart_${client.id}`, JSON.stringify(cart));
    }
  }, [cart, client, isLoading]);

  const handleQuantityChange = (productId: string, quantity: number) => {
    setCart((currentCart) => {
      if (quantity <= 0) {
        return currentCart.filter((item) => item.product.id !== productId);
      }
      return currentCart.map((item) =>
        item.product.id === productId ? { ...item, quantity } : item
      );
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

  const createOrder = async (status: OrderStatus) => {
    if (cart.length === 0 || !client) return;

    const orderItems: OrderItem[] = cart.map(item => {
       const customPrice = client?.customPrices?.[item.product.id];
       const sellingPrice = customPrice !== undefined ? customPrice : (item.product.sellingPrice || 0);
       return {
            productId: item.product.id,
            productName: item.product.name,
            originalQuantity: item.quantity,
            quantity: item.quantity, 
            orderAsUnits: !item.product.isPack,
            sellingPrice: sellingPrice,
            tva: item.product.tva,
        }
    });
    
    const orderData: Partial<Order> = {
        name: `${client.name} - Commande`,
        requester: client.name,
        clientId: client.id,
        items: orderItems,
        status: status,
        date: new Date().toISOString(),
    };

    if (requestedDeliveryDate) {
        orderData.requestedDeliveryDate = requestedDeliveryDate.toISOString();
    }

    try {
        const docRef = await addDoc(collection(db, "orders"), orderData);
        await setDoc(doc(db, `orders/${docRef.id}/events`, 'created'), {
            type: status === 'Panier' ? 'cart_saved' : 'order_placed',
            timestamp: new Date().toISOString(),
            clientName: client.name,
        });
        
        const successTitle = status === 'Panier' ? "Panier sauvegardé !" : "Commande envoyée !";
        const successDescription = status === 'Panier' 
            ? "Votre panier a été sauvegardé, vous pourrez y revenir plus tard."
            : "Votre commande a été transmise. Vous recevrez un devis prochainement.";

        toast({
            title: successTitle,
            description: successDescription,
        });
        setCart([]);
        localStorage.removeItem(`cart_${client.id}`);
        router.push('/pro');
    } catch (error) {
        console.error("Error creating order: ", error);
        toast({
            variant: "destructive",
            title: "Erreur",
            description: "Votre commande n'a pas pu être traitée."
        });
    }
  }

  const handlePlaceOrder = () => createOrder('En attente');
  const handleSaveCart = () => createOrder('Panier');


  if (isLoading || !client) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Loader2 className="h-16 w-16 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 sm:p-6 lg:p-8">
      <header className="flex items-center mb-6 pb-4 border-b">
        <Button variant="outline" size="icon" className="mr-4" asChild>
          <Link href="/pro">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <h1 className="text-3xl font-bold font-headline text-foreground">
          Votre Panier
        </h1>
      </header>
      
      {cart.length === 0 ? (
        <div className="text-center py-20">
          <p className="text-muted-foreground mb-4">Votre panier est vide.</p>
          <Button asChild>
            <Link href="/pro">Continuer vos achats</Link>
          </Button>
        </div>
      ) : (
        <div className="grid md:grid-cols-3 gap-8 items-start">
          <div className="md:col-span-2 space-y-4">
            {cart.map(item => (
              <Card key={item.product.id} className="flex items-center p-4">
                <Image src={item.product.image} alt={item.product.name} width={64} height={64} className="rounded-md mr-4"/>
                <div className="flex-grow">
                  <h3 className="font-semibold">{item.product.name.toUpperCase()}</h3>
                  <p className="text-sm text-muted-foreground">{client?.customPrices?.[item.product.id] ?? item.product.sellingPrice?.toFixed(2)} €</p>
                </div>
                <div className="flex items-center gap-2">
                    <Button size="icon" variant="outline" onClick={() => handleQuantityChange(item.product.id, item.quantity - 1)}><Minus className="h-4 w-4"/></Button>
                    <Input type="number" value={item.quantity} onChange={(e) => handleQuantityChange(item.product.id, parseInt(e.target.value) || 0)} className="w-16 text-center" />
                    <Button size="icon" variant="outline" onClick={() => handleQuantityChange(item.product.id, item.quantity + 1)}><Plus className="h-4 w-4"/></Button>
                    <Button size="icon" variant="ghost" className="text-destructive" onClick={() => handleQuantityChange(item.product.id, 0)}><Trash2 className="h-4 w-4"/></Button>
                </div>
              </Card>
            ))}
          </div>

          <Card className="sticky top-24">
            <CardHeader>
              <CardTitle>Résumé de la commande</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
               <div className="space-y-2 text-right">
                    <p className="text-sm">Total HT: <span className="font-semibold">{totals.totalHT.toFixed(2)} €</span></p>
                    {Object.entries(totals.taxes).map(([rate, amount]) => (
                        <p key={rate} className="text-xs text-muted-foreground">Dont TVA {rate}%: {amount.toFixed(2)} €</p>
                    ))}
                    <Separator/>
                    <p className="text-lg font-bold">Total TTC: <span className="text-primary">{totals.totalTTC.toFixed(2)} €</span></p>
                </div>
                 <Separator/>
                 <div className="space-y-2">
                     <p className="font-medium">Options de livraison</p>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant={"outline"}
                            className="w-full justify-start text-left font-normal"
                          >
                            <CalendarIcon className="mr-2 h-4 w-4" />
                            {requestedDeliveryDate ? format(requestedDeliveryDate, "PPP", { locale: fr }) : <span>Date de livraison souhaitée</span>}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0">
                          <Calendar
                            mode="single"
                            selected={requestedDeliveryDate}
                            onSelect={setRequestedDeliveryDate}
                            initialFocus
                          />
                        </PopoverContent>
                      </Popover>
                 </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-2">
                <Button className="w-full" onClick={handlePlaceOrder}>Valider et envoyer la commande</Button>
                <Button className="w-full" variant="secondary" onClick={handleSaveCart}>
                  <Save className="mr-2 h-4 w-4" />
                  Mettre en attente
                </Button>
            </CardFooter>
          </Card>
        </div>
      )}
    </div>
  );
}
