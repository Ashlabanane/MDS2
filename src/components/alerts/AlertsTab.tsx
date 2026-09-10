
"use client";

import { useState, useMemo, useEffect } from 'react';
import type { Product, StockAlert, StockAlertItem, UserRole } from '@/lib/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { CheckCircle, Trash2, Plus, FilePlus, Eye, Search, X } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { ScrollArea } from '../ui/scroll-area';
import { Checkbox } from '../ui/checkbox';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { useDebounce } from '@/hooks/use-debounce';

type StockAlertFormProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  onSave: (alertData: Omit<StockAlert, 'id' | 'date' | 'creator' | 'status'>) => void;
};

function StockAlertForm({ isOpen, onOpenChange, products, onSave }: StockAlertFormProps) {
    const [name, setName] = useState("");
    const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
    const [searchTerm, setSearchTerm] = useState("");
    const debouncedSearchTerm = useDebounce(searchTerm, 300);

    const filteredProducts = useMemo(() => {
        if (debouncedSearchTerm.length < 3) return [];
        return products.filter(p => p.name.toLowerCase().includes(debouncedSearchTerm.toLowerCase()));
    }, [products, debouncedSearchTerm]);

    const handleToggleProduct = (productId: string) => {
        setSelectedProductIds(prev => {
            const newSet = new Set(prev);
            if (newSet.has(productId)) {
                newSet.delete(productId);
            } else {
                newSet.add(productId);
            }
            return newSet;
        });
    };

    const handleSave = () => {
        const items: StockAlertItem[] = Array.from(selectedProductIds).map(id => {
            const product = products.find(p => p.id === id);
            return {
                productId: id,
                productName: product?.name || "Produit inconnu",
            };
        });
        
        onSave({ name, items });
        onOpenChange(false);
        setName("");
        setSelectedProductIds(new Set());
        setSearchTerm("");
    };

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-2xl h-[70vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Créer une alerte de stock</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4 flex-grow flex flex-col min-h-0">
                    <div>
                        <Label htmlFor="alert-name">Nom de l'alerte</Label>
                        <Input id="alert-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Inventaire Fruits & Légumes"/>
                    </div>
                     <div className="relative flex-grow flex flex-col min-h-0">
                        <Label>Produits à vérifier</Label>
                        <div className="relative mt-2">
                           <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                           <Input placeholder="Rechercher des produits..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="pl-10" />
                        </div>
                        <ScrollArea className="mt-2 border rounded-md flex-grow">
                           <div className="p-2 space-y-1">
                            {filteredProducts.map(product => (
                                <div key={product.id} className="flex items-center gap-3 p-2 rounded-md hover:bg-muted">
                                    <Checkbox 
                                        id={`check-${product.id}`}
                                        checked={selectedProductIds.has(product.id)}
                                        onCheckedChange={() => handleToggleProduct(product.id)}
                                    />
                                    <Label htmlFor={`check-${product.id}`} className="flex-grow cursor-pointer">{product.name}</Label>
                                </div>
                            ))}
                           </div>
                        </ScrollArea>
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
                    <Button onClick={handleSave} disabled={!name || selectedProductIds.size === 0}>Créer l'alerte</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

type StockAlertResolutionDialogProps = {
    alert: StockAlert | null;
    onClose: () => void;
    onResolve: (alertId: string, resolvedItems: { productId: string, stockMagasin: number, stockReserve: number }[]) => void;
};

function StockAlertResolutionDialog({ alert, onClose, onResolve }: StockAlertResolutionDialogProps) {
    const [resolvedStocks, setResolvedStocks] = useState<Record<string, { stockMagasin: number | string, stockReserve: number | string }>>({});

    useEffect(() => {
        if (alert) {
            setResolvedStocks({});
        }
    }, [alert]);

    const handleStockChange = (productId: string, field: 'stockMagasin' | 'stockReserve', value: string) => {
        setResolvedStocks(prev => ({
            ...prev,
            [productId]: {
                ...prev[productId],
                [field]: value,
            }
        }));
    };

    const handleSetNoStock = (productId: string) => {
        setResolvedStocks(prev => ({
            ...prev,
            [productId]: { stockMagasin: 0, stockReserve: 0 },
        }));
    };

    const handleResolve = () => {
        if (!alert) return;
        
        const finalResolvedItems = alert.items.map(item => ({
            productId: item.productId,
            stockMagasin: Number(resolvedStocks[item.productId]?.stockMagasin) || 0,
            stockReserve: Number(resolvedStocks[item.productId]?.stockReserve) || 0,
        }));

        onResolve(alert.id, finalResolvedItems);
        onClose();
    };

    if (!alert) return null;

    return (
        <Dialog open={true} onOpenChange={onClose}>
            <DialogContent className="max-w-2xl h-[70vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Résoudre l'alerte: {alert.name}</DialogTitle>
                    <DialogDescription>
                        Renseignez le stock actuel pour chaque produit. Le stock total sera la somme du stock magasin et réserve.
                    </DialogDescription>
                </DialogHeader>
                <ScrollArea className="flex-grow my-4">
                    <div className="space-y-4">
                        {alert.items.map(item => (
                            <div key={item.productId} className="p-4 border rounded-lg">
                                <h4 className="font-semibold">{item.productName}</h4>
                                <div className="grid sm:grid-cols-3 gap-2 mt-2">
                                    <div className="space-y-1">
                                        <Label htmlFor={`magasin-${item.productId}`}>Stock Magasin</Label>
                                        <Input id={`magasin-${item.productId}`} type="number" value={resolvedStocks[item.productId]?.stockMagasin ?? ''} onChange={(e) => handleStockChange(item.productId, 'stockMagasin', e.target.value)} placeholder="0"/>
                                    </div>
                                    <div className="space-y-1">
                                        <Label htmlFor={`reserve-${item.productId}`}>Stock Réserve</Label>
                                        <Input id={`reserve-${item.productId}`} type="number" value={resolvedStocks[item.productId]?.stockReserve ?? ''} onChange={(e) => handleStockChange(item.productId, 'stockReserve', e.target.value)} placeholder="0"/>
                                    </div>
                                     <div className="flex items-end">
                                        <Button variant="destructive" className="w-full" onClick={() => handleSetNoStock(item.productId)}>Pas de Stock</Button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </ScrollArea>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Annuler</Button>
                    <Button onClick={handleResolve}>Valider et Clôturer</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}


type AlertsTabProps = {
  stockAlerts: StockAlert[];
  products: Product[];
  onSave: (alertData: Omit<StockAlert, 'id' | 'date' | 'creator' | 'status'>, alertId?: string) => void;
  onResolve: (alertId: string, resolvedItems: { productId: string, stockMagasin: number, stockReserve: number }[]) => void;
  onDelete: (alertId: string) => void;
};

export default function AlertsTab({ stockAlerts, products, onSave, onResolve, onDelete }: AlertsTabProps) {
  const { userRole } = useAuth();
  const [isCreateFormOpen, setIsCreateFormOpen] = useState(false);
  const [selectedAlert, setSelectedAlert] = useState<StockAlert | null>(null);

  const openAlerts = useMemo(() => stockAlerts.filter(a => a.status === 'Ouvert'), [stockAlerts]);

  if (userRole !== 'Patron' && userRole !== 'Magasin') {
    return (
        <div className="text-center text-muted-foreground py-10">
            <p>Vous n'avez pas les droits pour voir cette section.</p>
        </div>
    );
  }

  return (
    <div className="space-y-4">
        <div className="flex justify-end">
            <Button onClick={() => setIsCreateFormOpen(true)}>
                <Plus className="mr-2"/> Créer une alerte
            </Button>
        </div>
      {openAlerts.length === 0 ? (
        <div className="text-center text-muted-foreground py-10">
            <CheckCircle className="mx-auto h-12 w-12 text-green-500" />
            <h3 className="mt-4 text-lg font-medium">Aucune alerte en cours</h3>
            <p className="mt-1 text-sm">Tout est en ordre pour le moment.</p>
        </div>
      ) : (
        openAlerts.map(alert => (
            <Card key={alert.id}>
                <CardHeader>
                    <div className="flex justify-between items-start">
                    <div>
                        <CardTitle>{alert.name}</CardTitle>
                        <CardDescription>
                         Créé par {alert.creator} le {format(new Date(alert.date), 'PPP', { locale: fr })} - {alert.items.length} produit(s)
                        </CardDescription>
                    </div>
                    </div>
                </CardHeader>
                <CardFooter className="flex justify-end gap-2">
                    <AlertDialog>
                        <AlertDialogTrigger asChild>
                            <Button variant="destructive" size="sm"><Trash2 className="mr-2 h-4 w-4" /> Supprimer</Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>Supprimer cette alerte ?</AlertDialogTitle>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction onClick={() => onDelete(alert.id)}>Supprimer</AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                    <Button variant="outline" size="sm" onClick={() => setSelectedAlert(alert)}>
                        <Eye className="mr-2 h-4 w-4"/> Traiter
                    </Button>
                </CardFooter>
            </Card>
        ))
      )}

      <StockAlertForm
        isOpen={isCreateFormOpen}
        onOpenChange={setIsCreateFormOpen}
        products={products}
        onSave={onSave}
      />
      <StockAlertResolutionDialog
        alert={selectedAlert}
        onClose={() => setSelectedAlert(null)}
        onResolve={onResolve}
      />
    </div>
  );
}
