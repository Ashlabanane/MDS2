
"use client";

import { useState, useMemo, useEffect, useRef } from 'react';
import type { Reception, ReceptionItem, Product, Location } from '@/lib/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DlcPicker } from '@/components/products/StockEditDialog';
import { Badge } from '@/components/ui/badge';
import Image from 'next/image';
import { Check, Plus, Save, X, AlertCircle, Warehouse, ScanLine } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { Progress } from '@/components/ui/progress';
import { doc, onSnapshot, setDoc, deleteDoc, collection } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';


type ReceptionPreparationDialogProps = {
  reception: Reception;
  products: Product[];
  locations: Location[];
  onClose: () => void;
  onFinalize: (reception: Reception, updatedItems: ReceptionItem[]) => void;
};

type EditingItemState = {
  productId: string;
  receivedQuantity: number | string;
  locationId: string;
  dlc?: Date;
  locationConfirmed: boolean;
};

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

export default function ReceptionPreparationDialog({ reception, products, locations, onClose, onFinalize }: ReceptionPreparationDialogProps) {
  const [preparedItems, setPreparedItems] = useState<Set<string>>(new Set());
  const [editingItems, setEditingItems] = useState<{ [productId: string]: EditingItemState }>({});
  const [internalItems, setInternalItems] = useState<ReceptionItem[]>(reception.items);
  const [isConfirmCloseOpen, setIsConfirmCloseOpen] = useState(false);
  const [isConfirmLocationChangeOpen, setIsConfirmLocationChangeOpen] = useState(false);
  const [locationChangeData, setLocationChangeData] = useState<{ productId: string, newLocationId: string } | null>(null);
  const { toast } = useToast();
  const scanInputRef = useRef<HTMLInputElement>(null);

   useEffect(() => {
    if (!reception.id) return;

    const preparedItemsCollectionRef = collection(db, `receptions/${reception.id}/preparedItems`);
    const unsubscribe = onSnapshot(preparedItemsCollectionRef, (snapshot) => {
        const items = new Set<string>();
        snapshot.forEach((doc) => {
            items.add(doc.id);
        });
        setPreparedItems(items);
    });

    if (scanInputRef.current) {
        scanInputRef.current.focus();
    }

    return () => unsubscribe();
  }, [reception.id]);

  const handleScan = (barcode: string) => {
    if (scanInputRef.current) {
        scanInputRef.current.value = "";
    }

    const product = products.find(p => productHasBarcode(p, barcode));

    if (!product) {
        toast({ variant: 'destructive', title: 'Produit non reconnu' });
        return;
    }

    const itemInReception = internalItems.find(item => item.productId === product.id);

    if (!itemInReception) {
        toast({ variant: 'destructive', title: 'Produit non dans cette réception', description: product.name });
        return;
    }

    if (itemInReception.quantity === 1) {
        handleTogglePrepared(product.id);
        toast({ title: "Produit marqué comme fait", description: product.name });
    } else {
        handleEditClick(itemInReception);
    }
  };

  const handleTogglePrepared = async (productId: string) => {
    const docRef = doc(db, `receptions/${reception.id}/preparedItems`, productId);
    if (preparedItems.has(productId)) {
      await deleteDoc(docRef);
    } else {
      await setDoc(docRef, { prepared: true, timestamp: new Date() });
    }
  };

  const handleEditClick = (item: ReceptionItem) => {
    const product = products.find(p => p.id === item.productId);
    if (!product) return;

    setEditingItems(prev => ({
      ...prev,
      [item.productId]: {
        productId: item.productId,
        receivedQuantity: item.receivedQuantity ?? item.quantity,
        locationId: item.locationId || product.locationId || '',
        dlc: item.dlc ? new Date(item.dlc) : undefined,
        locationConfirmed: !!item.locationId,
      },
    }));
  };

  const handleSaveEdit = (productId: string) => {
    const editedData = editingItems[productId];
    if (!editedData) return;

    setInternalItems(prevItems =>
      prevItems.map(item =>
        item.productId === productId
          ? {
              ...item,
              receivedQuantity: Number(editedData.receivedQuantity),
              dlc: editedData.dlc?.toISOString(),
              locationId: editedData.locationId,
            }
          : item
      )
    );

    handleCancelEdit(productId); // This just removes from editing state
    toast({ title: 'Modification enregistrée.' });
  };
  
  const handleLocationChange = (productId: string, newLocationId: string) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;

    setEditingItems(prev => ({ ...prev, [productId]: { ...prev[productId], locationId: newLocationId, locationConfirmed: false }}));

    if (product.stock > 0 && newLocationId !== product.locationId) {
        setLocationChangeData({ productId, newLocationId });
        setIsConfirmLocationChangeOpen(true);
    }
  };

  const confirmLocationChange = () => {
    if (!locationChangeData) return;
    const { productId } = locationChangeData;
    setEditingItems(prev => ({ ...prev, [productId]: { ...prev[productId], locationConfirmed: true }}));
    setIsConfirmLocationChangeOpen(false);
    setLocationChangeData(null);
  };

  const handleCancelEdit = (productId: string) => {
    setEditingItems(prev => {
        const newEditingItems = { ...prev };
        delete newEditingItems[productId];
        return newEditingItems;
    });
  };

  const handleFinalize = () => {
    onFinalize(reception, internalItems);
    onClose();
  };
  
  const handleCloseAttempt = () => {
      // Check if any changes were made before showing confirmation
      const hasChanges = preparedItems.size > 0 || Object.keys(editingItems).length > 0;
      if (hasChanges) {
          setIsConfirmCloseOpen(true);
      } else {
          onClose();
      }
  }

  const isComplete = preparedItems.size === internalItems.length;

  const progress = (preparedItems.size / internalItems.length) * 100;
  
  const isPartial = useMemo(() => internalItems.some(item => (item.receivedQuantity ?? item.quantity) < item.quantity), [internalItems]);


  return (
    <>
      <Dialog open={true} onOpenChange={(open) => !open && handleCloseAttempt()}>
        <DialogContent className="max-w-3xl h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Préparation de la Réception #{reception.id.slice(0, 5)}</DialogTitle>
            <DialogDescription>
              Vérifiez la quantité reçue pour chaque produit et marquez-le comme "fait".
            </DialogDescription>
             <div className="relative pt-2">
                <ScanLine className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                    ref={scanInputRef}
                    placeholder="Scanner un produit..."
                    className="pl-9"
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            handleScan(e.currentTarget.value);
                            e.preventDefault();
                        }
                    }}
                />
            </div>
          </DialogHeader>

            <div className="relative pt-2">
                <Progress value={progress} className={isPartial ? '[&>div]:bg-orange-500' : '[&>div]:bg-green-500'} />
                <p className="absolute text-xs font-semibold text-white top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
                    {Math.round(progress)}%
                </p>
            </div>


          <ScrollArea className="flex-grow mt-4">
            <div className="space-y-2 pr-4">
              {internalItems.map(item => {
                const product = products.find(p => p.id === item.productId);
                if (!product) return null;
                const isPrepared = preparedItems.has(item.productId);
                const isEditing = !!editingItems[item.productId];
                const receivedQty = item.receivedQuantity;
                const isItemPartial = receivedQty !== undefined && receivedQty < item.quantity;
                const currentEditState = editingItems[item.productId];
                const displayLocation = locations.find(l => l.id === (currentEditState?.locationId || item.locationId || product.locationId))?.name || 'N/A';
                
                return (
                  <div key={item.productId} className={`p-3 rounded-md border ${isPrepared ? 'bg-green-100 dark:bg-green-900/50' : 'bg-background'}`}>
                    <div className="flex items-center gap-4">
                      <Image src={product.image} alt={product.name} width={48} height={48} className="rounded-md" />
                      <div className="flex-grow">
                        <p className="font-semibold">{product.name}</p>
                        <p className="text-sm">Quantité: <span className="font-bold">{item.quantity}</span>
                            <span className="text-muted-foreground ml-2 flex items-center gap-1"><Warehouse className="h-4 w-4" />{displayLocation}</span>
                        </p>
                         {receivedQty !== undefined && (
                            <p className={`text-sm ${isItemPartial ? 'text-orange-600' : ''}`}>Reçu: <span className="font-bold">{receivedQty}</span></p>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button variant="outline" size="icon" onClick={() => handleEditClick(item)} disabled={isEditing}>
                          <Plus />
                        </Button>
                        <Button variant={isPrepared ? 'secondary' : 'default'} size="icon" onClick={() => handleTogglePrepared(item.productId)}>
                          <Check />
                        </Button>
                      </div>
                    </div>
                    {isEditing && currentEditState && (
                      <div className="mt-4 space-y-3 pt-4 border-t">
                         <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <Label htmlFor={`qty-${item.productId}`}>Quantité reçue</Label>
                                <Input
                                id={`qty-${item.productId}`}
                                type="number"
                                value={currentEditState.receivedQuantity}
                                onChange={e => setEditingItems(prev => ({ ...prev, [item.productId]: { ...prev[item.productId], receivedQuantity: e.target.value } }))}
                                className="h-10 w-24 text-base"
                                />
                            </div>
                            <div>
                                <Label>DLC</Label>
                                <DlcPicker
                                value={currentEditState.dlc}
                                onChange={date => setEditingItems(prev => ({ ...prev, [item.productId]: { ...prev[item.productId], dlc: date } }))}
                                disabled={false}
                                />
                            </div>
                        </div>
                        <div className="flex items-end gap-2">
                            <div className="flex-grow">
                                <Label>Localisation</Label>
                                <Select onValueChange={(value) => handleLocationChange(item.productId, value)} value={currentEditState.locationId}>
                                    <SelectTrigger><SelectValue placeholder="Choisir une localisation" /></SelectTrigger>
                                    <SelectContent>
                                        {locations.map(loc => <SelectItem key={loc.id} value={loc.id}>{loc.name}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </div>
                             <Button size="sm" variant={currentEditState.locationConfirmed ? 'secondary' : 'default'} onClick={() => setEditingItems(prev => ({ ...prev, [item.productId]: { ...prev[item.productId], locationConfirmed: true }}))} disabled={currentEditState.locationId === "" || (product.stock > 0 && currentEditState.locationId !== product.locationId && !currentEditState.locationConfirmed)}>
                                {currentEditState.locationConfirmed ? 'Confirmé' : 'Fait'}
                            </Button>
                        </div>
                        <div className="flex justify-end gap-2">
                           <Button variant="ghost" size="sm" onClick={() => handleCancelEdit(item.productId)}><X className="mr-2"/>Annuler</Button>
                           <Button size="sm" onClick={() => handleSaveEdit(item.productId)}><Save className="mr-2"/>Sauvegarder</Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
          
          <DialogFooter className="pt-4 border-t">
             {isPartial && <p className="text-sm text-orange-600 flex items-center gap-2 mr-auto"><AlertCircle className="h-4 w-4"/> Réception partielle détectée.</p>}
            <AlertDialog>
                <AlertDialogTrigger asChild>
                    <Button disabled={!isComplete}>Valider la Réception</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Confirmer la réception ?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Cette action mettra à jour le stock pour tous les produits de cette liste. L'opération est irréversible.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction onClick={handleFinalize}>Confirmer</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={isConfirmCloseOpen} onOpenChange={setIsConfirmCloseOpen}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Êtes-vous sûr de vouloir fermer ?</AlertDialogTitle>
                <AlertDialogDescription>
                    Les modifications non sauvegardées seront perdues.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Rester</AlertDialogCancel>
                <AlertDialogAction onClick={onClose}>Fermer quand même</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
       <AlertDialog open={isConfirmLocationChangeOpen} onOpenChange={setIsConfirmLocationChangeOpen}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Changement de localisation</AlertDialogTitle>
                <AlertDialogDescription>
                    Ce produit a déjà du stock dans un autre emplacement. Êtes-vous sûr de vouloir changer son emplacement par défaut ?
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel onClick={() => {
                    handleCancelEdit(locationChangeData!.productId);
                    setIsConfirmLocationChangeOpen(false);
                }}>Annuler</AlertDialogCancel>
                <AlertDialogAction onClick={confirmLocationChange}>Confirmer</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
