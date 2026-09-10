

"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { collection, doc, onSnapshot, getDocs, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/hooks/useAuth";
import type { Product, Client } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import Image from "next/image";
import { Loader2, ArrowLeft, Search, Save, AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useToast } from "@/hooks/use-toast";
import { useDebounce } from "@/hooks/use-debounce";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

export default function PricingPage() {
    const { userRole } = useAuth();
    const { toast } = useToast();
    const [clients, setClients] = useState<Client[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [selectedClient, setSelectedClient] = useState<Client | null>(null);
    const [customPrices, setCustomPrices] = useState<{ [productId: string]: number | string }>({});
    const [availableProductIds, setAvailableProductIds] = useState<string[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");
    const debouncedSearchTerm = useDebounce(searchTerm, 300);

    useEffect(() => {
        const clientUnsubscribe = onSnapshot(collection(db, "clients"), (snapshot) => {
            const fetchedClients: Client[] = [];
            snapshot.forEach(doc => fetchedClients.push({ id: doc.id, ...doc.data() } as Client));
            setClients(fetchedClients.sort((a, b) => a.name.localeCompare(b.name)));
        });

        const fetchProducts = async () => {
            const productsSnapshot = await getDocs(collection(db, "products"));
            const fetchedProducts: Product[] = [];
            productsSnapshot.forEach(doc => fetchedProducts.push({ id: doc.id, ...doc.data() } as Product));
            setProducts(fetchedProducts.sort((a, b) => a.name.localeCompare(b.name)));
        };

        Promise.all([fetchProducts()]).then(() => setIsLoading(false));

        return () => {
            clientUnsubscribe();
        };
    }, []);

    const handleClientChange = (clientId: string) => {
        const client = clients.find(c => c.id === clientId);
        if (client) {
            setSelectedClient(client);
            setCustomPrices(client.customPrices || {});
            if (client.availableProductIds === undefined) {
                setAvailableProductIds(products.map(p => p.id));
            } else {
                setAvailableProductIds(client.availableProductIds);
            }
        }
    };
    
    const handlePriceChange = (productId: string, value: string) => {
        setCustomPrices(prev => ({
            ...prev,
            [productId]: value,
        }));
    };
    
    const handleToggleProductAvailability = (productId: string) => {
        setAvailableProductIds(prev => 
            prev.includes(productId)
                ? prev.filter(id => id !== productId)
                : [...prev, productId]
        );
    };

    const handleSelectAll = (select: boolean) => {
        setAvailableProductIds(select ? products.map(p => p.id) : []);
    };

    const handleSave = async () => {
        if (!selectedClient) return;

        setIsSaving(true);
        const clientRef = doc(db, "clients", selectedClient.id);
        
        const pricesToSave: { [productId: string]: number } = {};
        Object.entries(customPrices).forEach(([productId, price]) => {
            const numPrice = parseFloat(price as string);
            if (!(price === "" || price === null) && !isNaN(numPrice)) {
                pricesToSave[productId] = numPrice;
            }
        });
        
        const finalPrices = { ...(selectedClient.customPrices || {})};
        
        products.forEach(p => {
            if (pricesToSave.hasOwnProperty(p.id)) {
                 finalPrices[p.id] = pricesToSave[p.id];
            } else if ((customPrices[p.id] === '' || customPrices[p.id] === null) && finalPrices.hasOwnProperty(p.id)) {
                 delete finalPrices[p.id];
            }
        });

        try {
            await updateDoc(clientRef, { 
                customPrices: finalPrices,
                availableProductIds: availableProductIds
            });
            toast({
                title: "Personnalisation sauvegardée",
                description: `Les prix et le catalogue pour ${selectedClient.name} ont été mis à jour.`
            });
            setSelectedClient(prev => prev ? { ...prev, customPrices: finalPrices, availableProductIds: availableProductIds } : null);
        } catch (error) {
            console.error("Error saving customization:", error);
            toast({
                variant: "destructive",
                title: "Erreur",
                description: "Impossible de sauvegarder la personnalisation."
            });
        } finally {
            setIsSaving(false);
        }
    };

    const filteredProducts = useMemo(() => {
        if (!debouncedSearchTerm) return products;
        return products.filter(p => p.name.toLowerCase().includes(debouncedSearchTerm.toLowerCase()));
    }, [products, debouncedSearchTerm]);


    if (userRole !== 'Patron') {
        return (
             <div className="flex items-center justify-center min-h-screen bg-background">
                <Card className="w-full max-w-sm text-center">
                    <CardHeader>
                        <CardTitle>Accès refusé</CardTitle>
                        <CardDescription>Vous n'avez pas les droits pour accéder à cette page.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <Button asChild>
                            <Link href="/">Retour à l'accueil</Link>
                        </Button>
                    </CardContent>
                </Card>
             </div>
        )
    }

    if (isLoading) {
        return <div className="flex items-center justify-center h-screen"><Loader2 className="h-16 w-16 animate-spin text-primary" /></div>;
    }

    return (
        <div className="container mx-auto p-4 sm:p-6 lg:p-8">
            <header className="flex items-center mb-6 pb-4 border-b">
                 <Button variant="outline" size="icon" className="mr-4" asChild>
                    <Link href="/">
                        <ArrowLeft className="h-4 w-4" />
                    </Link>
                </Button>
                <h1 className="text-3xl font-bold font-headline text-foreground">
                    Personnalisation Client
                </h1>
            </header>

            <Card>
                <CardHeader>
                    <CardTitle>Sélectionnez un client</CardTitle>
                    <div className="grid md:grid-cols-2 gap-4 items-center pt-4">
                        <Select onValueChange={handleClientChange} value={selectedClient?.id || ""}>
                            <SelectTrigger className="text-base h-11">
                                <SelectValue placeholder="Choisir un client..." />
                            </SelectTrigger>
                            <SelectContent>
                                {clients.map(c => <SelectItem key={c.id} value={c.id} className="text-base py-2">{c.name}</SelectItem>)}
                            </SelectContent>
                        </Select>
                        {selectedClient && (
                            <div className="flex justify-end">
                                <Button onClick={handleSave} disabled={isSaving}>
                                    {isSaving ? <Loader2 className="animate-spin mr-2"/> : <Save className="mr-2"/>}
                                    Sauvegarder
                                </Button>
                            </div>
                        )}
                    </div>
                </CardHeader>
                <CardContent>
                    {selectedClient ? (
                        <div className="space-y-4">
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                                <Input 
                                    placeholder="Rechercher un produit..." 
                                    className="pl-10"
                                    value={searchTerm}
                                    onChange={e => setSearchTerm(e.target.value)}
                                />
                            </div>
                             <div className="flex items-center justify-between">
                                <Label htmlFor="toggle-all" className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <span>{availableProductIds.length} / {products.length} produits visibles</span>
                                </Label>
                                <Button variant="link" onClick={() => handleSelectAll(availableProductIds.length < products.length)}>{availableProductIds.length < products.length ? "Tout sélectionner" : "Tout déselectionner"}</Button>
                            </div>
                            <ScrollArea className="h-[60vh] border rounded-md">
                                <div className="p-4 space-y-3">
                                    {filteredProducts.length > 0 ? (
                                        filteredProducts.map(product => {
                                            const customPrice = customPrices[product.id];
                                            const defaultPrice = product.sellingPrice || 0;
                                            const hasCustomPrice = customPrice !== undefined && customPrice !== '' && customPrice !== null;
                                            
                                            return (
                                                <div key={product.id} className="grid grid-cols-1 md:grid-cols-4 items-center gap-4 p-3 border rounded-lg bg-background">
                                                    <div className="flex items-center gap-4 col-span-1 md:col-span-2">
                                                         <Checkbox
                                                            id={`check-${product.id}`}
                                                            checked={availableProductIds.includes(product.id)}
                                                            onCheckedChange={() => handleToggleProductAvailability(product.id)}
                                                        />
                                                        <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md object-cover" />
                                                        <div className="flex-grow">
                                                            <Label htmlFor={`check-${product.id}`} className="font-semibold cursor-pointer">{product.name.toUpperCase()}</Label>
                                                        </div>
                                                    </div>
                                                     <p className="text-sm text-muted-foreground">
                                                        Prix par défaut: {defaultPrice.toFixed(2)} €
                                                    </p>
                                                    <div className="col-span-1 flex items-center justify-end gap-4">
                                                         {hasCustomPrice && <AlertTriangle className="h-5 w-5 text-amber-500" />}
                                                         <div className="w-40">
                                                            <Input
                                                              type="number"
                                                              step="0.01"
                                                              placeholder="Prix personnalisé"
                                                              value={customPrice ?? ''}
                                                              onChange={e => handlePriceChange(product.id, e.target.value)}
                                                              className={hasCustomPrice ? 'border-amber-500' : ''}
                                                            />
                                                         </div>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    ) : (
                                        <div className="text-center py-20 text-muted-foreground">
                                            <p>Aucun produit trouvé pour votre recherche.</p>
                                        </div>
                                    )}
                                </div>
                            </ScrollArea>
                        </div>
                    ) : (
                        <div className="text-center py-20 text-muted-foreground">
                            <p>Veuillez sélectionner un client pour commencer à modifier son catalogue et ses prix.</p>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
