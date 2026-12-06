

"use client";

import React, { useState, useMemo } from "react";
import type { Reception, ReceptionStatus, Product, Supplier, ReceptionItem, Location, Category, Rayon, Order } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { ArrowDownToLine, ArrowUpFromLine, Plus, Pencil, Trash2, Undo, Download } from "lucide-react";
import QuickStockDialog, { type QuickDirection } from "./QuickStockDialog";
import ReceptionForm from "./ReceptionForm";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { useAuth } from "@/hooks/useAuth";
import { Badge } from "../ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "../ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import Image from "next/image";
import { ScrollArea } from "../ui/scroll-area";
import { format } from "date-fns";
import ReceptionPreparationDialog from "./ReceptionPreparationDialog";
import { runAction } from "@/lib/action";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type ReceptionListProps = {
  receptions: Reception[];
  products: Product[];
  suppliers: Supplier[];
  locations: Location[];
  categories: Category[];
  rayons: Rayon[];
  orders: Order[];
  onAddReception: (items: ReceptionItem[], status: ReceptionStatus, receptionToUpdate?: Reception, name?: string, note?: string) => void;
  onPriceValidation: (reception: Reception) => void;
  onFinalizeReception: (reception: Reception, updatedItems: ReceptionItem[]) => void;
  onCancelReception: (reception: Reception) => void;
  onReceptionStatusChange: (receptionId: string, status: ReceptionStatus) => void;
  onDeleteReception: (receptionId: string) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  onAddProduct: (product: import("@/lib/types").ProductInput, newImage?: string, initialStock?: number) => Promise<Product | undefined>;
  onDemandProduct: (product: Product, quantity: number) => void;
  onAddToCart: (productId: string, quantity: number, orderAsUnits: boolean) => void;
  /** Après une entrée ou une sortie de stock rapide. */
  onStockMoved?: () => void;
};

const ALL_TABS: ReceptionStatus[] = ['Demande', 'En attente', 'Préparation', 'Validé'];
const DEPOT_TABS: ReceptionStatus[] = ['Préparation', 'Validé'];
const TAB_LABELS: Partial<Record<ReceptionStatus, string>> = { Demande: 'Demandes', 'Préparation': 'À pointer', 'Validé': 'Validées' };

function ReceptionListComponent({
  receptions,
  products,
  suppliers,
  locations,
  categories,
  rayons,
  orders,
  onAddReception,
  onPriceValidation,
  onFinalizeReception,
  onCancelReception,
  onReceptionStatusChange,
  onDeleteReception,
  onUpdateProduct,
  onDeleteProduct,
  onAddProduct,
  onDemandProduct,
  onAddToCart,
  onStockMoved,
}: ReceptionListProps) {
  const { userRole } = useAuth();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const TABS = userRole === 'Patron' ? ALL_TABS : (userRole === 'Dépôt' ? DEPOT_TABS : []);
  const [activeTab, setActiveTab] = useState<ReceptionStatus>(TABS[0]);
  const [selectedReception, setSelectedReception] = useState<Reception | null>(null);
  const [receptionToEdit, setReceptionToEdit] = useState<Reception | null>(null);
  const [receptionToPrepare, setReceptionToPrepare] = useState<Reception | null>(null);
  const [formInitialStatus, setFormInitialStatus] = useState<ReceptionStatus>('Demande');
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickDirection, setQuickDirection] = useState<QuickDirection>('in');
  const openQuick = (direction: QuickDirection) => {
    setQuickDirection(direction);
    setQuickOpen(true);
  };


  const handleEdit = (reception: Reception) => {
    setReceptionToEdit(reception);
    setIsFormOpen(true);
  }

  const handleAdd = (status: ReceptionStatus) => {
    setReceptionToEdit(null);
    setFormInitialStatus(status);
    setIsFormOpen(true);
  }
  
  const filteredReceptions = useMemo(() => receptions.filter(r => r.status === activeTab), [receptions, activeTab]);

  const handleConfirmValidation = (reception: Reception) => {
    onPriceValidation(reception);
  };
  
  const generateRecapPdf = (reception: Reception) =>
    runAction(async () => {
      const { downloadReceptionRecapPdf } = await import("@/lib/pdf/receptions");
      await downloadReceptionRecapPdf(reception, products, suppliers);
      return true;
    }, { error: "Génération du PDF impossible" });

  const hasPriceChanges = (reception: Reception) => {
    return reception.items.some(item => {
        const originalProduct = products.find(p => p.id === item.productId);
        if (!originalProduct) return true; 

        const hasNewPurchasePrice = item.purchasePrice !== undefined;
        const hasNewSellingPrice = item.sellingPrice !== undefined;
        
        return hasNewPurchasePrice || hasNewSellingPrice;
    });
  };


  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-semibold">Bons de Réception</h2>
        <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => openQuick("in")}>
          <ArrowDownToLine className="mr-2 h-4 w-4" /> Entrée rapide
        </Button>
        <Button variant="outline" onClick={() => openQuick("out")}>
          <ArrowUpFromLine className="mr-2 h-4 w-4" /> Sortie rapide
        </Button>
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button>
                    <Plus className="mr-2 h-4 w-4" /> Nouveau...
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
                <DropdownMenuItem onClick={() => handleAdd('Demande')}>
                    Bon de Demande
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleAdd('En attente')}>
                    Bon de Réception
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
        </div>
      </div>
      <QuickStockDialog
        open={quickOpen}
        onOpenChange={setQuickOpen}
        direction={quickDirection}
        onDirectionChange={setQuickDirection}
        products={products}
        locations={locations}
        onDone={() => onStockMoved?.()}
      />

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as ReceptionStatus)}>
        <TabsList className="grid h-auto w-full" style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}>
          {TABS.map(tab => {
            const count = receptions.filter(r => r.status === tab).length;
            return (
              <TabsTrigger key={tab} value={tab} className="gap-1 px-1 text-xs sm:text-sm">
                <span className="truncate">{TAB_LABELS[tab] ?? tab}</span>
                {count > 0 && tab !== 'Validé' && <span className="rounded-full bg-muted-foreground/15 px-1.5 text-[11px] tabular-nums">{count}</span>}
              </TabsTrigger>
            );
          })}
        </TabsList>
        <div className="mt-4">
            {filteredReceptions.length > 0 ? (
                <div className="grid gap-3 lg:grid-cols-2">
                {filteredReceptions.map((reception) => {
                    const editable = reception.status === 'Demande' || reception.status === 'En attente';
                    const priceCount = reception.items.filter(i => i.purchasePrice !== undefined || i.sellingPrice !== undefined).length;
                    return (
                    <Card key={reception.id} className="flex flex-col">
                        <CardHeader className="space-y-1 p-4 pb-2">
                            <div className="flex items-start justify-between gap-2">
                                <CardTitle className="min-w-0 break-words text-lg leading-tight">{reception.name ? reception.name.toUpperCase() : `Réception n°${reception.number ?? reception.id.slice(0,5)}`}</CardTitle>
                                <Badge variant={reception.isPartial ? 'destructive' : 'secondary'} className="shrink-0">{reception.isPartial ? 'Partielle' : reception.status}</Badge>
                            </div>
                            <CardDescription>
                                {reception.creator} · {new Date(reception.date).toLocaleDateString('fr-FR')} · {reception.items.length} produit{reception.items.length > 1 ? 's' : ''}
                                {priceCount > 0 && editable && <span className="text-amber-700"> · {priceCount} prix modifié{priceCount > 1 ? 's' : ''}</span>}
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="flex-1 px-4 pb-3">
                            <ul className="space-y-0.5 text-sm text-muted-foreground">
                                {reception.items.slice(0,3).map((item, index) => (
                                    <li key={index} className="flex justify-between gap-3">
                                        <span className="truncate">{item.productName.toUpperCase()}</span>
                                        <span className="shrink-0 font-medium tabular-nums text-foreground">× {item.receivedQuantity ?? item.quantity}</span>
                                    </li>
                                ))}
                                {reception.items.length > 3 && <li className="text-xs">+ {reception.items.length - 3} autre{reception.items.length - 3 > 1 ? 's' : ''}</li>}
                            </ul>
                            {reception.note && <p className="mt-2 line-clamp-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">{reception.note}</p>}
                        </CardContent>
                        <CardFooter className="flex items-center gap-1 border-t p-2 pl-3">
                            {editable && (
                                <>
                                
                                {(
                                    <AlertDialog>
                                        <AlertDialogTrigger asChild>
                                            <Button variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground hover:text-destructive" aria-label="Supprimer le bon"><Trash2 className="h-4 w-4" /></Button>
                                        </AlertDialogTrigger>
                                        <AlertDialogContent>
                                            <AlertDialogHeader><AlertDialogTitle>Supprimer ce bon ?</AlertDialogTitle><AlertDialogDescription>Le bon et sa liste de produits seront définitivement supprimés. Le stock n'est pas modifié.</AlertDialogDescription></AlertDialogHeader>
                                            <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={() => onDeleteReception(reception.id)}>Supprimer</AlertDialogAction></AlertDialogFooter>
                                        </AlertDialogContent>
                                    </AlertDialog>
                                )}
                                <Button variant="ghost" className="h-10" onClick={() => handleEdit(reception)}>
                                    <Pencil className="mr-2 h-4 w-4"/> Modifier
                                </Button>
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button className="ml-auto h-10">
                                            {reception.status === 'Demande' ? 'Passer en réception' : 'Valider'}
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>{reception.status === 'Demande' ? 'Passer en bon de réception ?' : 'Valider le bon de réception ?'}</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                {reception.status === 'Demande'
                                                    ? "Le bon passe « En attente » : vous pourrez y saisir les prix d'achat à l'arrivée de la marchandise."
                                                    : `Le bon passe en préparation pour le pointage.${priceCount ? ` Les prix de ${priceCount} produit${priceCount > 1 ? 's' : ''} seront mis à jour.` : ''}`}
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => {
                                                if (reception.status === 'Demande') {
                                                    onReceptionStatusChange(reception.id, 'En attente');
                                                } else {
                                                    handleConfirmValidation(reception);
                                                }
                                            }}>Confirmer</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                                </>
                            )}
                            {reception.status === 'Préparation' && (
                                <>
                                
                                {userRole === 'Patron' && (
                                    <AlertDialog>
                                        <AlertDialogTrigger asChild>
                                            <Button variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground hover:text-destructive" aria-label="Supprimer le bon"><Trash2 className="h-4 w-4" /></Button>
                                        </AlertDialogTrigger>
                                        <AlertDialogContent>
                                            <AlertDialogHeader><AlertDialogTitle>Supprimer ce bon ?</AlertDialogTitle><AlertDialogDescription>Le bon et sa liste de produits seront définitivement supprimés. Le stock n'est pas modifié.</AlertDialogDescription></AlertDialogHeader>
                                            <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={() => onDeleteReception(reception.id)}>Supprimer</AlertDialogAction></AlertDialogFooter>
                                        </AlertDialogContent>
                                    </AlertDialog>
                                )}
                                {userRole === 'Patron' && hasPriceChanges(reception) && (
                                    <Button variant="ghost" className="h-10" onClick={() => onPriceValidation(reception)}>
                                        <Download className="mr-2 h-4 w-4"/> Étiquettes
                                    </Button>
                                )}
                                <Button onClick={() => setReceptionToPrepare(reception)} className="ml-auto h-10">Pointer</Button>
                                </>
                            )}
                            {reception.status === 'Validé' && (
                                <>
                                  <Button variant="ghost" className="h-10" onClick={() => generateRecapPdf(reception)}>
                                    <Download className="mr-2 h-4 w-4"/> Récapitulatif
                                  </Button>
                                  {userRole === 'Patron' && (
                                     <AlertDialog>
                                        <AlertDialogTrigger asChild>
                                            <Button variant="outline" className="ml-auto h-10"><Undo className="mr-2 h-4 w-4"/> Annuler</Button>
                                        </AlertDialogTrigger>
                                        <AlertDialogContent>
                                            <AlertDialogHeader><AlertDialogTitle>Annuler la réception ?</AlertDialogTitle><AlertDialogDescription>Le stock ajouté par cette réception sera retiré (mouvements inverses tracés) et la réception repassera « En attente ».</AlertDialogDescription></AlertDialogHeader>
                                            <AlertDialogFooter>
                                                <AlertDialogCancel>Revenir</AlertDialogCancel>
                                                <AlertDialogAction onClick={() => onCancelReception(reception)}>Confirmer l'annulation</AlertDialogAction>
                                            </AlertDialogFooter>
                                        </AlertDialogContent>
                                    </AlertDialog>
                                  )}
                                </>
                            )}
                        </CardFooter>
                    </Card>
                    );
                })}
                </div>
            ) : (
                <p className="text-center text-muted-foreground py-10">Aucune réception dans cet état.</p>
            )}
        </div>
      </Tabs>

      <ReceptionForm
        isOpen={isFormOpen}
        setIsOpen={setIsFormOpen}
        products={products}
        suppliers={suppliers}
        locations={locations}
        receptionToEdit={receptionToEdit}
        onSave={onAddReception}
        onUpdateProduct={onUpdateProduct}
        onDeleteProduct={onDeleteProduct}
        categories={categories}
        rayons={rayons}
        onAddProduct={onAddProduct}
        onDemandProduct={onDemandProduct}
        initialStatus={formInitialStatus}
        orders={orders}
        receptions={receptions}
        onAddToCart={onAddToCart}
      />
      
      {receptionToPrepare && (
        <ReceptionPreparationDialog
          reception={receptions.find(r => r.id === receptionToPrepare.id) ?? receptionToPrepare}
          products={products}
          locations={locations}
          onClose={() => setReceptionToPrepare(null)}
          onFinalize={onFinalizeReception}
        />
      )}

       <Dialog open={!!selectedReception} onOpenChange={() => setSelectedReception(null)}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Détails de la Réception #{selectedReception?.id.slice(0,5)}</DialogTitle>
                <DialogDescription>
                    Par {selectedReception?.creator} le {selectedReception ? format(new Date(selectedReception.date), 'dd/MM/yyyy') : ''}
                </DialogDescription>
            </DialogHeader>
            <ScrollArea className="h-72 mt-4">
                <div className="p-1 space-y-2">
                {selectedReception?.items.map(item => {
                    const product = products.find(p => p.id === item.productId);
                    return (
                        <div key={item.productId} className="flex items-center gap-4 p-2 border rounded-md">
                            {product && <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md object-cover"/>}
                            <div className="flex-grow">
                                <p className="font-semibold">{item.productName.toUpperCase()}</p>
                                <p className="text-sm">Quantité demandée: {item.quantity}</p>
                                {item.receivedQuantity !== undefined && <p className="text-sm">Quantité reçue: {item.receivedQuantity}</p>}
                            </div>
                        </div>
                    )
                })}
                </div>
            </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  );
}


const ReceptionList = React.memo(ReceptionListComponent);
export default ReceptionList;

    