

"use client";

import React, { useState, useEffect, useMemo } from "react";
import { collection, onSnapshot, query, where, orderBy, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Order, Product, Client } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { Loader2, ArrowLeft, History, Download } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { fr } from 'date-fns/locale';
import jsPDF from "jspdf";
import "jspdf-autotable";
import { getPriceHT } from "@/lib/utils";


const statusColors: { [key in Order['status']]: "default" | "secondary" | "destructive" | "outline" } = {
  "Panier": "secondary",
  "En attente": "default",
  "Validé": "outline",
  "Refusé": "destructive",
  "Livré": "outline",
};

const statusBgColors: { [key in Order['status']]: string } = {
  "Panier": "bg-gray-400",
  "En attente": "bg-yellow-500",
  "Validé": "bg-blue-500",
  "Refusé": "bg-red-500",
  "Livré": "bg-green-500",
};

const generateOrderPdf = (order: Order, products: Product[], client: Client | null) => {
    const doc = new jsPDF();
    const margin = 10;
    const pageWidth = doc.internal.pageSize.getWidth();
    let y = 15;

    // --- Company Info ---
    doc.roundedRect(margin, y, (pageWidth / 2) - margin - 5, 40, 3, 3, 'S');
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text("Le Monde des Saveurs", margin + 5, y + 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text("SAS LANA", margin + 5, y + 15);
    doc.text("190 Rue Aristide Briand", margin + 5, y + 20);
    doc.text("76600 Le Havre", margin + 5, y + 25);
    doc.text("RCS Le Havre : B 849 124 391", margin + 5, y + 30);
    
    // --- Client Info ---
    if (client) {
        const clientX = (pageWidth / 2) + 5;
        doc.roundedRect(clientX, 15, (pageWidth / 2) - margin - 5, 40, 3, 3, 'S');
        doc.setFontSize(12);
        doc.setFont('helvetica', 'bold');
        doc.text(client.name, clientX + 5, 23);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.text(client.address, clientX + 5, 30);
        doc.text(`${client.postalCode} ${client.city}`, clientX + 5, 35);
        doc.text(client.phone, clientX + 5, 40);
    }
    
    y += 60;

    // --- Document Title ---
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text(`Devis Commande #${order.id.slice(0, 5)}`, margin, y);
    y += 10;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Date: ${new Date(order.date).toLocaleDateString()}`, margin, y);
    y+= 15;
    
    const tableHead = ['Produit', 'Quantité', 'Prix U. TTC', 'TVA', 'Total TTC'];
    const tableBody = order.items.map(item => {
        const product = products.find(p => p.id === item.productId);
        const price = client?.customPrices?.[item.productId] ?? item.sellingPrice ?? product?.sellingPrice ?? 0;
        const tvaRate = item.tva ?? product?.tva ?? '0';
        const totalTTC = price * item.originalQuantity;

        return [
            item.productName.toUpperCase(),
            item.originalQuantity.toString(),
            `${price.toFixed(2)} €`,
            `${tvaRate}%`,
            `${totalTTC.toFixed(2)} €`
        ];
    });

    (doc as any).autoTable({ startY: y, head: [tableHead], body: tableBody, theme: 'grid' });
    y = (doc as any).lastAutoTable.finalY + 10;

    let totalHT = 0;
    let totalTTC = 0;
    const taxes: {[key: string]: number} = {};

    order.items.forEach(item => {
        const product = products.find(p => p.id === item.productId);
        const price = client?.customPrices?.[item.productId] ?? item.sellingPrice ?? product?.sellingPrice ?? 0;
        const tvaRate = item.tva ?? product?.tva ?? '0';
        const priceHT = getPriceHT(price, tvaRate);
        const itemTotalTTC = price * item.originalQuantity;
        const itemTotalHT = priceHT * item.originalQuantity;

        totalTTC += itemTotalTTC;
        totalHT += itemTotalHT;

        if (!taxes[tvaRate]) taxes[tvaRate] = 0;
        taxes[tvaRate] += itemTotalTTC - itemTotalHT;
    });

    doc.setFontSize(10);
    doc.text(`Total HT: ${totalHT.toFixed(2)} €`, pageWidth - margin, y, { align: 'right' });
    y += 7;
    
    Object.entries(taxes).forEach(([rate, amount]) => {
         if (amount > 0) {
             doc.text(`Dont TVA ${rate}%: ${amount.toFixed(2)} €`, pageWidth - margin, y, { align: 'right' });
             y += 5;
         }
    });

    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text(`Total TTC: ${totalTTC.toFixed(2)} €`, pageWidth - margin, y, { align: 'right' });

    doc.save(`devis_${order.id.slice(0, 5)}.pdf`);
};


function ProOrdersPage() {
    const [orders, setOrders] = useState<Order[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [clients, setClients] = useState<Client[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const { client, userRole } = useAuth();
    const [activeTab, setActiveTab] = useState<"current" | "history">("current");

     useEffect(() => {
        const clientsUnsub = onSnapshot(collection(db, "clients"), (snapshot) => {
            setClients(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Client)));
        });
        return () => clientsUnsub();
    }, []);

    useEffect(() => {
        setIsLoading(true);

        const productsUnsubscribe = onSnapshot(collection(db, "products"), (snapshot) => {
            setProducts(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product)));
        });

        let orderQuery;
        
        if (client?.id) {
             orderQuery = query(
                collection(db, "orders"), 
                where("clientId", "==", client.id)
            );
        } else if (userRole === 'Patron') {
            orderQuery = query(collection(db, "orders"), where("clientId", ">", ""));
        } else if (userRole === 'Pro' && !client?.id) {
            setOrders([]);
            setIsLoading(false);
            return () => productsUnsubscribe();
        } else {
            setOrders([]);
            setIsLoading(false);
            return () => productsUnsubscribe();
        }

        const unsubscribe = onSnapshot(orderQuery, (snapshot) => {
            const fetchedOrders: Order[] = [];
            snapshot.forEach(doc => {
                fetchedOrders.push({ id: doc.id, ...doc.data() } as Order);
            });
            fetchedOrders.sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
            setOrders(fetchedOrders);
            setIsLoading(false);
        }, () => setIsLoading(false));

        return () => {
            unsubscribe();
            productsUnsubscribe();
        };
    }, [client, userRole]);

    const { currentOrders, historyOrders } = useMemo(() => {
        const current = orders.filter(o => o.status === 'En attente' || o.status === 'Panier' || o.status === 'Validé');
        const history = orders.filter(o => o.status === 'Livré' || o.status === 'Refusé');
        return { currentOrders: current, historyOrders: history };
    }, [orders]);


    if (isLoading) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-background">
                <Loader2 className="h-16 w-16 animate-spin text-primary" />
            </div>
        );
    }
    
    if ((userRole !== 'Pro' && userRole !== 'Patron') || (userRole === 'Pro' && !client)) {
        return (
             <div className="flex items-center justify-center min-h-screen bg-background">
                <Card className="w-full max-w-sm text-center">
                    <CardHeader>
                        <CardTitle>Accès refusé</CardTitle>
                        <CardDescription>Vous n'avez pas les droits pour accéder à cette page.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <Button asChild>
                            <Link href="/">Retour</Link>
                        </Button>
                    </CardContent>
                </Card>
             </div>
        )
    }

    const renderOrderList = (orderList: Order[]) => (
         <div className="space-y-4">
            {orderList.length > 0 ? (
                orderList.map(order => {
                    const orderClient = clients.find(c => c.id === order.clientId);
                    return (
                        <Card key={order.id}>
                        <CardHeader>
                            <div className="flex justify-between items-center">
                            <div>
                                <CardTitle className="text-lg">{order.name || `Commande #${order.id.slice(0,5)}`}</CardTitle>
                                {userRole === 'Patron' && !client && orderClient && <CardDescription>Client: {orderClient.name}</CardDescription>}
                            </div>
                            <Badge variant={statusColors[order.status]}>
                                <span className={`mr-2 h-2 w-2 rounded-full ${statusBgColors[order.status]}`}></span>
                                {order.status}
                            </Badge>
                            </div>
                            <CardDescription>
                                {format(new Date(order.date), 'PPP', { locale: fr })} - {order.items.length} article(s)
                            </CardDescription>
                        </CardHeader>
                        <CardFooter className="justify-end">
                            <Button variant="outline" size="sm" onClick={() => generateOrderPdf(order, products, orderClient || null)}>
                                <Download className="mr-2 h-4 w-4"/>
                                Télécharger le devis
                            </Button>
                        </CardFooter>
                        </Card>
                    );
                })
            ) : (
                <div className="text-center py-16 text-muted-foreground">
                    <p>Aucune commande dans cette catégorie.</p>
                </div>
            )}
        </div>
    );

    return (
        <div className="container mx-auto p-4 sm:p-6 lg:p-8">
            <header className="flex items-center mb-6 pb-4 border-b">
                 <Button variant="outline" size="icon" className="mr-4" asChild>
                    <Link href="/pro">
                        <ArrowLeft className="h-4 w-4" />
                    </Link>
                </Button>
                <div className="flex-grow">
                    <h1 className="text-3xl font-bold font-headline text-foreground flex items-center gap-2">
                        <History />
                        Mes Commandes
                    </h1>
                </div>
            </header>

            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
                <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="current">Commandes en cours</TabsTrigger>
                    <TabsTrigger value="history">Historique</TabsTrigger>
                </TabsList>
                <TabsContent value="current" className="mt-6">
                    {renderOrderList(currentOrders)}
                </TabsContent>
                <TabsContent value="history" className="mt-6">
                     {renderOrderList(historyOrders)}
                </TabsContent>
            </Tabs>
        </div>
    );
}

export default ProOrdersPage;
