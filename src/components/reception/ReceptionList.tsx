

"use client";

import React, { useState, useMemo } from "react";
import type { Reception, ReceptionStatus, Product, Supplier, ReceptionItem, Location, Category, Rayon, Order } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Plus, Eye, Pencil, Trash2, Undo, Download, AlertTriangle } from "lucide-react";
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
import jsPDF from "jspdf";
import "jspdf-autotable";
import JsBarcode from 'jsbarcode';
import { getPriceHT, calculateMargin } from "@/lib/utils";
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
  onAddProduct: (product: Omit<Product, 'id' | 'image' | 'stock'>, newImage?: string, initialStock?: number) => Promise<Product | undefined>;
  onDemandProduct: (product: Product, quantity: number) => void;
  onAddToCart: (productId: string, quantity: number, orderAsUnits: boolean) => void;
};

const ALL_TABS: ReceptionStatus[] = ['Demande', 'En attente', 'Préparation', 'Validé'];
const DEPOT_TABS: ReceptionStatus[] = ['Préparation', 'Validé'];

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
}: ReceptionListProps) {
  const { userRole } = useAuth();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const TABS = userRole === 'Patron' ? ALL_TABS : (userRole === 'Dépôt' ? DEPOT_TABS : []);
  const [activeTab, setActiveTab] = useState<ReceptionStatus>(TABS[0]);
  const [selectedReception, setSelectedReception] = useState<Reception | null>(null);
  const [receptionToEdit, setReceptionToEdit] = useState<Reception | null>(null);
  const [receptionToPrepare, setReceptionToPrepare] = useState<Reception | null>(null);
  const [formInitialStatus, setFormInitialStatus] = useState<ReceptionStatus>('Demande');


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
  
  const generateRecapPdf = (reception: Reception) => {
    const doc = new jsPDF();
    
    const firstProduct = products.find(p => p.id === reception.items[0]?.productId);
    const supplierName = firstProduct ? suppliers.find(s => s.id === firstProduct.supplierId)?.name || 'Fournisseur non spécifié' : 'Fournisseur non spécifié';

    doc.text(`Récapitulatif de Réception #${reception.id.slice(0, 5)}`, 14, 15);
    doc.setFontSize(12);
    doc.text(`Fournisseur: ${supplierName}`, 14, 22);
    doc.text(`Date: ${new Date(reception.date).toLocaleDateString()}`, 14, 29);

    const tableColumn = ["Produit", "Qté Demandée", "Qté Reçue", "PA HT", "PV HT", "PV TTC", "Marge", "Code-barres"];
    const tableRows = reception.items.map(item => {
        const product = products.find(p => p.id === item.productId);
        const purchasePrice = item.purchasePrice ?? product?.purchasePrice ?? 0;
        const sellingPrice = item.sellingPrice ?? product?.sellingPrice ?? 0;
        const tva = product?.tva;
        const sellingPriceHT = getPriceHT(sellingPrice, tva);
        const margin = calculateMargin(sellingPrice, purchasePrice, tva);

        return [
            item.productName.toUpperCase(),
            item.quantity.toString(),
            (item.receivedQuantity ?? 'N/A').toString(),
            `${purchasePrice.toFixed(2)}€`,
            `${sellingPriceHT.toFixed(2)}€`,
            `${sellingPrice.toFixed(2)}€`,
            margin ? `${margin.toFixed(2)}%` : 'N/A',
            product?.barcode1 || '',
        ];
    });

    (doc as any).autoTable({
        head: [tableColumn],
        body: tableRows,
        startY: 35,
        didDrawCell: (data: any) => {
            if (data.section === 'body' && data.column.index === 7) {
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
                        doc.addImage(barcodeDataUrl, 'PNG', data.cell.x + 2, data.cell.y + 2, data.cell.width - 4, data.cell.height - 4);
                    } catch (e) {
                        console.error('Barcode generation error:', e);
                        doc.text(String(barcodeValue), data.cell.x + data.cell.width / 2, data.cell.y + data.cell.height / 2, { align: 'center', baseline: 'middle' });
                    }
                }
            }
        },
    });

    doc.save(`recap_reception_${reception.id.slice(0, 5)}.pdf`);
  };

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
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-semibold">Bons de Réception</h2>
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

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as ReceptionStatus)}>
        <TabsList className={`grid w-full ${TABS.length === 4 ? 'grid-cols-4' : (TABS.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}`}>
          {TABS.map(tab => (
            <TabsTrigger key={tab} value={tab}>{tab}</TabsTrigger>
          ))}
        </TabsList>
        <div className="mt-6">
            {filteredReceptions.length > 0 ? (
                <div className="space-y-4">
                {filteredReceptions.map((reception) => (
                    <Card key={reception.id}>
                        <CardHeader>
                            <div className="flex justify-between items-start">
                                <div>
                                    <CardTitle>Réception {reception.name ? reception.name.toUpperCase() : `#${reception.id.slice(0,5)}`}</CardTitle>
                                    <CardDescription>
                                        Créé par {reception.creator} le {new Date(reception.date).toLocaleDateString()}
                                    </CardDescription>
                                </div>
                                <Badge variant={reception.isPartial ? 'destructive' : 'default'}>{reception.status}</Badge>
                            </div>
                        </CardHeader>
                        <CardContent>
                            <h4 className="font-semibold mb-2">Produits ({reception.items.length}):</h4>
                            <ul className="list-disc pl-5 text-sm text-muted-foreground">
                                {reception.items.slice(0,3).map((item, index) => (
                                    <li key={index}>{item.productName.toUpperCase()} - Qté: {item.quantity}</li>
                                ))}
                                {reception.items.length > 3 && <li>... et {reception.items.length - 3} autre(s)</li>}
                            </ul>
                        </CardContent>
                        <CardFooter className="flex flex-col sm:flex-row justify-end gap-2 flex-wrap items-stretch sm:items-center">
                             {(reception.status === 'Demande' || reception.status === 'En attente') && (
                                <>
                                 <Button variant="outline" className="w-full sm:w-auto" size="sm" onClick={() => handleEdit(reception)}>
                                    <Pencil className="mr-2 h-4 w-4"/> Modifier
                                 </Button>
                                  <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="destructive" className="w-full sm:w-auto" size="sm"><Trash2 className="mr-2 h-4 w-4" /> Supprimer</Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader><AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle><AlertDialogDescription>Cette action est irréversible et supprimera ce bon de réception.</AlertDialogDescription></AlertDialogHeader>
                                        <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={() => onDeleteReception(reception.id)}>Supprimer</AlertDialogAction></AlertDialogFooter>
                                    </AlertDialogContent>
                                  </AlertDialog>
                                  <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button className="w-full sm:w-auto">
                                            {reception.status === 'Demande' ? "Transférer en 'En attente'" : 'Valider la Réception'}
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Confirmer l'action ?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                {reception.status === 'Demande' 
                                                    ? "Le bon de demande passera au statut 'En attente' et pourra être complété avec les prix."
                                                    : "Le statut de la réception passera à 'Préparation'."
                                                }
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
                             {(reception.status === 'Préparation') && (
                                <div className="flex flex-col sm:flex-row justify-end gap-2 w-full">
                                    {userRole === 'Patron' && (
                                        <AlertDialog>
                                            <AlertDialogTrigger asChild>
                                                <Button variant="destructive" className="w-full sm:w-auto" size="sm"><Trash2 className="mr-2 h-4 w-4" /> Supprimer</Button>
                                            </AlertDialogTrigger>
                                            <AlertDialogContent>
                                                <AlertDialogHeader><AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle><AlertDialogDescription>Cette action est irréversible et supprimera ce bon de réception.</AlertDialogDescription></AlertDialogHeader>
                                                <AlertDialogFooter>
                                                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                                                    <AlertDialogAction onClick={() => onDeleteReception(reception.id)}>Supprimer</AlertDialogAction>
                                                </AlertDialogFooter>
                                            </AlertDialogContent>
                                        </AlertDialog>
                                    )}
                                    {userRole === 'Patron' && hasPriceChanges(reception) && (
                                        <Button variant="outline" className="w-full sm:w-auto" size="sm" onClick={() => onPriceValidation(reception)}>
                                            <Download className="mr-2 h-4 w-4"/> Générer PDF
                                        </Button>
                                    )}
                                    <Button onClick={() => setReceptionToPrepare(reception)} className="w-full sm:w-auto">Préparer</Button>
                                </div>
                             )}
                             {reception.status === 'Validé' && (
                                <>
                                  <Button variant="outline" className="w-full sm:w-auto" size="sm" onClick={() => generateRecapPdf(reception)}>
                                    <Download className="mr-2 h-4 w-4"/> Récapitulatif
                                  </Button>
                                  {userRole === 'Patron' && (
                                     <AlertDialog>
                                        <AlertDialogTrigger asChild>
                                            <Button variant="outline" className="w-full sm:w-auto" size="sm"><Undo className="mr-2 h-4 w-4"/> Annuler</Button>
                                        </AlertDialogTrigger>
                                        <AlertDialogContent>
                                            <AlertDialogHeader><AlertDialogTitle>Annuler la réception ?</AlertDialogTitle><AlertDialogDescription>Cette action est irréversible et réajustera les stocks des produits concernés.</AlertDialogDescription></AlertDialogHeader>
                                            <AlertDialogFooter>
                                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                                <AlertDialogAction onClick={() => onCancelReception(reception)}>Confirmer l'annulation</AlertDialogAction>
                                            </AlertDialogFooter>
                                        </AlertDialogContent>
                                    </AlertDialog>
                                  )}
                                </>
                             )}
                        </CardFooter>
                    </Card>
                ))}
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
          reception={receptionToPrepare}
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

    