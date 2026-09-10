

"use client";

import React, { useState, useMemo } from "react";
import type { Order, OrderStatus, Product, Location, Supplier, Client, OrderItem, Category, Rayon } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Check, Truck, X, Eye, Pencil, Undo, Trash2, StickyNote, Save, Download, FileSignature, Calculator, MoreVertical, AlertTriangle, Send } from "lucide-react";
import OrderDetailsDialog from "./OrderDetailsDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Textarea } from "../ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Label } from "../ui/label";
import { jsPDF } from 'jspdf';
import 'jspdf-autotable';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "../ui/dialog";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import Image from "next/image";
import { calculateMargin, getPriceHT, cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../ui/dropdown-menu";
import Link from "next/link";


type OrderCardProps = {
  order: Order;
  products: Product[];
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  rayons: Rayon[];
  clients: Client[];
  onStatusChange: (orderId: string, status: OrderStatus) => void;
  onEditOrder: (order: Order) => void;
  onUpdateOrderDetails: (order: Order, items: typeof order.items) => void;
  onUpdateOrderItems: (orderId: string, items: OrderItem[]) => void;
  onUpdateProductDetails: (productId: string, updates: Partial<Product>) => void;
  onUpdateOrderNote: (orderId: string, newNote: string) => void;
  onUpdateOrderName: (orderId: string, newName: string) => void;
  onAcknowledgePartial: (orderId: string) => void;
  onDeleteRefusedOrder: (orderId: string) => void;
  onAddClient: (client: Omit<Client, 'id' | 'customPrices'>) => void;
  onUpdateProductMargin: (productId: string, newMargin: number) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  onSaveClientCustomPrices: (clientId: string, customPrices: { [productId: string]: number }) => void;
  onReportItem: (currentOrder: Order, itemToReport: OrderItem) => void;
  onDemandProduct: (product: Product, quantity: number) => void;
};

const statusColors: { [key in OrderStatus]: "default" | "secondary" | "destructive" | "outline" } = {
  "Panier": "default",
  "En attente": "default",
  "Validé": "secondary",
  "Refusé": "destructive",
  "Livré": "outline",
};

const statusBgColors: { [key in OrderStatus]: string } = {
  "Panier": "bg-blue-500",
  "En attente": "bg-yellow-500",
  "Validé": "bg-green-500",
  "Refusé": "bg-red-500",
  "Livré": "bg-gray-500",
};

const CLIENT_TYPE_OPTIONS: { value: 'none' | 'new' | 'existing'; label: string }[] = [
  { value: 'none', label: 'Aucun client' },
  { value: 'new', label: 'Nouveau client' },
  { value: 'existing', label: 'Client existant' },
];


function OrderCardComponent({ 
    order,
    products, 
    categories,
    locations,
    suppliers,
    rayons,
    clients,
    onStatusChange, 
    onEditOrder, 
    onUpdateOrderDetails,
    onUpdateOrderItems,
    onUpdateProductDetails,
    onUpdateOrderNote,
    onUpdateOrderName,
    onAcknowledgePartial,
    onDeleteRefusedOrder,
    onAddClient,
    onUpdateProductMargin,
    onUpdateProduct,
    onDeleteProduct,
    onSaveClientCustomPrices,
    onReportItem,
    onDemandProduct,
}: OrderCardProps) {
  const { userRole } = useAuth();
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [noteText, setNoteText] = useState(order.note || '');
  const [isNotePopoverOpen, setIsNotePopoverOpen] = useState(false);
  const [nameText, setNameText] = useState(order.name || '');
  const [isNamePopoverOpen, setIsNamePopoverOpen] = useState(false);
  
  const [isPdfDialogOpen, setIsPdfDialogOpen] = useState(false);
  const [isPdfDialogConfirmCloseOpen, setIsPdfDialogConfirmCloseOpen] = useState(false);
  const [pdfType, setPdfType] = useState<'commande' | 'livraison' | null>(null);
  const [clientType, setClientType] = useState<'none' | 'new' | 'existing'>('none');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [newClient, setNewClient] = useState({ name: '', address: '', postalCode: '', city: '', phone: ''});
  const [saveNewClient, setSaveNewClient] = useState(false);
  const [isPdfPreviewOpen, setIsPdfPreviewOpen] = useState(false);
  const [isEditingPdfItems, setIsEditingPdfItems] = useState(false);
  const [pdfItems, setPdfItems] = useState<OrderItem[]>([]);
  const [clientIdForPdf, setClientIdForPdf] = useState<string | null>(null);


  const handleNoteSave = () => {
    onUpdateOrderNote(order.id, noteText);
    setIsNotePopoverOpen(false);
  }

  const handleNameSave = () => {
    onUpdateOrderName(order.id, nameText);
    setIsNamePopoverOpen(false);
  }

  const resetPdfGenerator = () => {
    setIsPdfDialogOpen(false);
    setIsPdfPreviewOpen(false);
    setIsEditingPdfItems(false);
    setPdfType(null);
    setClientType('none');
    setSelectedClientId(null);
    setClientIdForPdf(null);
    setNewClient({ name: '', address: '', postalCode: '', city: '', phone: '' });
    setSaveNewClient(false);
    setPdfItems([]);
  }

  const handlePdfDialogClose = () => {
    resetPdfGenerator();
  }

  const handlePdfDialogOpenChange = (open: boolean) => {
    if(!open) {
        setIsPdfDialogConfirmCloseOpen(true);
    } else {
        setIsPdfDialogOpen(true);
    }
  }

  const handleOpenPdfPreview = () => {
    const client = clientType === 'existing' && selectedClientId ? clients.find(c => c.id === selectedClientId) : (order.clientId ? clients.find(c => c.id === order.clientId) : null);

    if (client) {
      setClientIdForPdf(client.id);
    }
    
    const itemsWithPrice = order.items.map(item => {
        const product = products.find(p => p.id === item.productId);
        // Use client custom price if available, otherwise default product price
        const customPrice = client?.customPrices?.[item.productId];
        
        return {
            ...item,
            sellingPrice: customPrice !== undefined ? customPrice : (item.sellingPrice || product?.sellingPrice || 0),
            tva: item.tva || product?.tva,
        };
    });
    setPdfItems(itemsWithPrice);
    setIsPdfDialogOpen(false);
    setIsPdfPreviewOpen(true);
  };


  const generatePdf = async () => {
    const doc = new jsPDF();
    const margin = 10;
    const pageWidth = doc.internal.pageSize.getWidth();
    let y = 15;

    // --- Company Info ---
    doc.setDrawColor(180);
    doc.roundedRect(margin, y, (pageWidth / 2) - margin - 5, 40, 3, 3, 'S');
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text("Le Monde des Saveurs".toUpperCase(), margin + 5, y + 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text("SAS LANA".toUpperCase(), margin + 5, y + 15);
    doc.text("190 Rue Aristide Briand".toUpperCase(), margin + 5, y + 20);
    doc.text("76600 Le Havre".toUpperCase(), margin + 5, y + 25);
    doc.text("RCS Le Havre : B 849 124 391".toUpperCase(), margin + 5, y + 30);
    

    // --- Client Info ---
    let finalClient: (Client & {id: string}) | (Omit<Client, 'id' | 'customPrices'>) | null = null;
    
    if (pdfType === 'livraison') {
        const clientForPdf = clientIdForPdf ? clients.find(c => c.id === clientIdForPdf) : null;
        if (clientForPdf) {
            finalClient = clientForPdf;
        } else if (clientType === 'new' && newClient.name) {
            finalClient = newClient;
             if (saveNewClient) {
                // We'll add the client and get an ID, but can't do it here directly
            }
        }

        if(finalClient) {
            const clientX = (pageWidth / 2) + 5;
            doc.roundedRect(clientX, 15, (pageWidth / 2) - margin - 5, 40, 3, 3, 'S');
            doc.setFontSize(12);
            doc.setFont('helvetica', 'bold');
            doc.text(finalClient.name.toUpperCase(), clientX + 5, 23);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(10);
            doc.text(finalClient.address.toUpperCase(), clientX + 5, 30);
            doc.text(`${finalClient.postalCode} ${finalClient.city.toUpperCase()}`, clientX + 5, 35);
            doc.text(finalClient.phone, clientX + 5, 40);
        }
    }
    
    y += 60; // Add more space


    // --- Document Title ---
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    const title = pdfType === 'livraison' ? 'Bon de Livraison' : 'Bon de Commande';
    doc.text(`${title} #${order.id.slice(0, 5)}`.toUpperCase(), margin, y);
    y += 10;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Date: ${new Date(order.date).toLocaleDateString()}`, margin, y);
    y+= 15;

    const itemsToPrint = pdfItems.filter(item => {
      if (pdfType === 'livraison') {
        const deliveredQty = item.deliveredQuantity ?? item.originalQuantity;
        return deliveredQty > 0;
      }
      return true;
    });

    const tableHead = ['Produit'.toUpperCase(), 'Quantité'.toUpperCase(), 'Prix U. HT'.toUpperCase(), 'TVA', 'Total HT'.toUpperCase()];
    const tableBody = itemsToPrint.map(item => {
        const product = products.find(p => p.id === item.productId);
        const price = item.sellingPrice || 0;
        const tvaRate = item.tva || product?.tva || '0';
        const priceHT = getPriceHT(price, tvaRate);
        
        const deliveredQty = item.deliveredQuantity ?? item.originalQuantity;
        let effectiveQuantity = pdfType === 'livraison' ? deliveredQty : item.originalQuantity;

        if (product?.isPack && !item.orderAsUnits) {
            effectiveQuantity = effectiveQuantity * (product.packQuantity || 1);
        }

        const totalHT = priceHT * effectiveQuantity;

        const productInfo = product?.isPack && !item.orderAsUnits 
            ? `${pdfType === 'livraison' ? deliveredQty : item.originalQuantity} pack(s) de ${product.packQuantity}`
            : `${pdfType === 'livraison' ? deliveredQty : item.originalQuantity} unité(s)`;

        return [
            item.productName.toUpperCase(),
            productInfo.toUpperCase(),
            `${priceHT.toFixed(3)} €`,
            `${tvaRate || '0'}%`,
            `${totalHT.toFixed(3)} €`
        ];
    });

    (doc as any).autoTable({
        startY: y,
        head: [tableHead],
        body: tableBody,
        theme: 'grid',
        headStyles: { fillColor: [34, 197, 94] },
    });

    y = (doc as any).lastAutoTable.finalY + 10;

    // --- Totals ---
    let totalHT = 0;
    let totalTTC = 0;
    let totalWeight = 0;
    const taxes: {[key: string]: number} = {};

    itemsToPrint.forEach(item => {
        const product = products.find(p => p.id === item.productId);
        const price = item.sellingPrice || 0;
        const tvaRate = item.tva || product?.tva || '0';
        
        const deliveredQty = item.deliveredQuantity ?? item.originalQuantity;
        let effectiveQuantity = pdfType === 'livraison' ? deliveredQty : item.originalQuantity;

        if (product?.isPack && !item.orderAsUnits) {
            effectiveQuantity = effectiveQuantity * (product.packQuantity || 1);
        }

        const priceHT = getPriceHT(price, tvaRate);
        const itemTotalHT = priceHT * effectiveQuantity;
        const itemTotalTTC = price * effectiveQuantity;

        totalHT += itemTotalHT;
        totalTTC += itemTotalTTC;
        
        const tvaKey = tvaRate || '0';
        if (!taxes[tvaKey]) {
            taxes[tvaKey] = 0;
        }
        taxes[tvaKey] += itemTotalTTC - itemTotalHT;
        
        if (product?.weight) {
          const itemWeight = product.isPack && !item.orderAsUnits
              ? (product.weight * (product.packQuantity || 1)) * (pdfType === 'livraison' ? deliveredQty : item.originalQuantity)
              : product.weight * (pdfType === 'livraison' ? deliveredQty : item.originalQuantity);
          totalWeight += itemWeight;
        }
    });

    if (y > 240) { doc.addPage(); y = margin; }
    
    doc.setFontSize(10);
    doc.text(`Poids brute: ${(totalWeight / 1000).toFixed(2)} kg`, margin, y);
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
    y += 10;

    if (order.note) {
      if (y > 250) { doc.addPage(); y = margin; }
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text("Note:", margin, y);
      y += 5;
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      const noteLines = doc.splitTextToSize(order.note, pageWidth - margin * 2);
      doc.text(noteLines, margin, y);
    }
    
    doc.save(`${title.replace(' ', '_')}_${order.id.slice(0, 5)}.pdf`);

    // --- Save custom prices ---
    if (clientIdForPdf) {
      const customPricesToSave: { [productId: string]: number } = {};
      pdfItems.forEach(item => {
        if (item.sellingPrice !== undefined) {
          customPricesToSave[item.productId] = item.sellingPrice;
        }
      });

      if (Object.keys(customPricesToSave).length > 0) {
        onSaveClientCustomPrices(clientIdForPdf, customPricesToSave);
      }
    }


    resetPdfGenerator();

    if (pdfType === 'livraison' && clientType === 'new' && saveNewClient) {
        onAddClient(newClient);
    }
  };


  const getBadgeVariant = (): "default" | "secondary" | "destructive" | "outline" => {
    if (order.status === 'Livré' && order.isPartial && !order.isAcknowledged) {
        return "destructive"; // Orange-like
    }
    return statusColors[order.status];
  }

  const getBadgeBgColor = () => {
    if (order.status === 'Livré' && order.isPartial && !order.isAcknowledged) {
        return "bg-orange-500";
    }
    return statusBgColors[order.status];
  }
  
  const isCaucriOrder = order.requester === 'Caucri' || !!order.name?.startsWith('Caucri -');
  const canEdit = userRole === 'Patron' || userRole === 'Magasin' || (userRole === 'Caucri' && isCaucriOrder);
  const canValidate = userRole === 'Patron' || userRole === 'Magasin';


  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex justify-between items-start">
            <div>
              <div className="flex items-center gap-2">
                  <CardTitle>{order.name?.toUpperCase() || `Commande #${order.id.slice(0, 5)}`}</CardTitle>
              </div>
              <CardDescription>
                Demandé par {order.requester} le {new Date(order.date).toLocaleDateString()}
              </CardDescription>
            </div>
             <div className="flex items-center gap-2">
                {(canEdit) && (
                    <Popover open={isNamePopoverOpen} onOpenChange={setIsNamePopoverOpen}>
                        <PopoverTrigger asChild>
                            <Button variant="outline" size="icon">
                                <FileSignature className={`h-4 w-4 ${order.name ? 'text-primary' : ''}`} />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-80">
                            <div className="grid gap-4">
                                <div className="space-y-2">
                                    <h4 className="font-medium leading-none">Renommer la commande</h4>
                                    <p className="text-sm text-muted-foreground">
                                       Donnez un nom à cette commande pour la retrouver plus facilement.
                                    </p>
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="name">Nom</Label>
                                    <Input id="name" value={nameText} onChange={(e) => setNameText(e.target.value.toUpperCase())} />
                                </div>
                                <Button onClick={handleNameSave}><Save className="mr-2"/> Sauvegarder</Button>
                            </div>
                        </PopoverContent>
                    </Popover>
                )}
                {(order.note || canEdit) && (
                    <Popover open={isNotePopoverOpen} onOpenChange={setIsNotePopoverOpen}>
                        <PopoverTrigger asChild>
                            <Button variant="outline" size="icon">
                                <StickyNote className={`h-4 w-4 ${order.note ? 'text-primary' : ''}`} />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-80">
                            <div className="grid gap-4">
                                <div className="space-y-2">
                                    <h4 className="font-medium leading-none">Note de commande</h4>
                                    <p className="text-sm text-muted-foreground">
                                        {canEdit ? "Ajoutez ou modifiez une note pour cette commande." : "Note de la commande."}
                                    </p>
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="note">Note</Label>
                                    <Textarea id="note" value={noteText} onChange={(e) => setNoteText(e.target.value)} readOnly={!canEdit} />
                                </div>
                                {canEdit && <Button onClick={handleNameSave}><Save className="mr-2"/> Sauvegarder</Button>}
                            </div>
                        </PopoverContent>
                    </Popover>
                )}
                <Badge variant={getBadgeVariant()}>
                    <span className={`mr-2 h-2 w-2 rounded-full ${getBadgeBgColor()}`}></span>
                    {order.status}
                </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <h4 className="font-semibold mb-2">Produits:</h4>
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            {order.items.slice(0, 3).map((item, index) => {
               const product = products.find(p => p.id === item.productId);
               const isPack = product?.isPack;
               const orderedAsUnits = item.orderAsUnits;
               return(
                <li key={`${item.productId}-${index}`}>
                  {item.productName.toUpperCase()} - Quantité: {item.originalQuantity} {isPack && !orderedAsUnits ? `pack(s) de ${product.packQuantity}` : (isPack && orderedAsUnits ? 'unité(s)' : '')}
                </li>
              )
            })}
            {order.items.length > 3 && <li>... et {order.items.length - 3} autre(s)</li>}
          </ul>
        </CardContent>
        <CardFooter className="flex justify-end gap-2 flex-wrap">
          {canEdit && (order.status === "Panier" || order.status === "En attente") && (
            <AlertDialog>
                <AlertDialogTrigger asChild>
                    <Button size="sm" variant="destructive"><Trash2 className="mr-2 h-4 w-4" /> Supprimer</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Supprimer la commande ?</AlertDialogTitle>
                        <AlertDialogDescription>Cette action est irréversible.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction onClick={() => onDeleteRefusedOrder(order.id)}>Supprimer</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
          )}

          {(order.status === "Panier" || order.status === "En attente") && canEdit && (
            <Button size="sm" onClick={() => onEditOrder(order)}>
              <Pencil className="mr-2 h-4 w-4" /> Modifier
            </Button>
          )}
          
          {order.status === "Validé" && (
             <Button asChild variant="outline" size="sm">
                <Link href={`/orders/${order.id}/prepare`}>
                  <Eye className="mr-2 h-4 w-4" /> Préparer
                </Link>
             </Button>
          )}

          {order.status === "Livré" && (
             <Button variant="outline" size="sm" onClick={() => setIsDetailsOpen(true)}>
                <Eye className="mr-2 h-4 w-4" /> Voir détails
            </Button>
          )}
          
          {userRole === "Patron" && (order.status === "Validé" || order.status === "Livré" || order.status === "Refusé") && (
            <Dialog open={isPdfDialogOpen} onOpenChange={handlePdfDialogOpenChange}>
                <DialogTrigger asChild>
                    <Button variant="outline" size="sm"><Download className="mr-2 h-4 w-4"/> Exporter PDF</Button>
                </DialogTrigger>
                <DialogContent>
                    {!pdfType ? (
                        <>
                            <DialogHeader>
                                <DialogTitle>Type d'export</DialogTitle>
                                <DialogDescription>
                                    Quel type de document souhaitez-vous générer ?
                                </DialogDescription>
                            </DialogHeader>
                            <div className="flex gap-4 py-4">
                                <Button className="w-full" onClick={() => { setPdfType('commande'); handleOpenPdfPreview(); }}>Bon de Commande</Button>
                                <Button className="w-full" onClick={() => setPdfType('livraison')}>Bon de Livraison</Button>
                            </div>
                        </>
                    ) : (
                         <>
                            <DialogHeader>
                                <DialogTitle>Exporter le Bon de Livraison</DialogTitle>
                                <DialogDescription>
                                    Vous pouvez ajouter un client au bon de livraison. Cette étape est optionnelle.
                                </DialogDescription>
                            </DialogHeader>
                            <RadioGroup value={clientType} onValueChange={(value) => setClientType(value as any)} className="my-4 grid gap-3 sm:grid-cols-3">
                                {CLIENT_TYPE_OPTIONS.map((option) => (
                                  <Label
                                    key={option.value}
                                    htmlFor={`client-${option.value}`}
                                    className={cn(
                                      "flex cursor-pointer items-center justify-center rounded-xl border px-4 py-3 text-sm font-medium transition",
                                      clientType === option.value ? "border-primary bg-primary/10 text-primary" : "border-muted text-muted-foreground"
                                    )}
                                  >
                                    <RadioGroupItem value={option.value} id={`client-${option.value}`} className="sr-only" />
                                    {option.label}
                                  </Label>
                                ))}
                            </RadioGroup>
                            
                            {clientType === 'new' && (
                                <div className="space-y-2 border p-4 rounded-md">
                                    <Input placeholder="Nom du client" value={newClient.name} onChange={(e) => setNewClient({...newClient, name: e.target.value.toUpperCase()})} />
                                    <Input placeholder="Adresse" value={newClient.address} onChange={(e) => setNewClient({...newClient, address: e.target.value.toUpperCase()})} />
                                    <div className="flex gap-2">
                                        <Input placeholder="Code Postal" value={newClient.postalCode} onChange={(e) => setNewClient({...newClient, postalCode: e.target.value})} />
                                        <Input placeholder="Ville" value={newClient.city} onChange={(e) => setNewClient({...newClient, city: e.target.value.toUpperCase()})} />
                                    </div>
                                    <Input placeholder="Numéro de téléphone" value={newClient.phone} onChange={(e) => setNewClient({...newClient, phone: e.target.value})} />
                                    <div className="flex items-center space-x-2 pt-2">
                                        <Checkbox id="save-client" checked={saveNewClient} onCheckedChange={(checked) => setSaveNewClient(!!checked)} />
                                        <Label htmlFor="save-client">Sauvegarder ce client</Label>
                                    </div>
                                </div>
                            )}

                            {clientType === 'existing' && (
                                <Select onValueChange={setSelectedClientId}>
                                    <SelectTrigger className="h-11 text-base">
                                        <SelectValue placeholder="Sélectionner un client existant" />
                                    </SelectTrigger>
                                    <SelectContent className="max-h-60 overflow-y-auto">
                                        {clients.map(client => (
                                            <SelectItem key={client.id} value={client.id} className="py-3 text-base">
                                                {client.name.toUpperCase()}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                            
                            <DialogFooter>
                                <Button variant="secondary" onClick={() => setPdfType(null)}>Retour</Button>
                                <Button onClick={handleOpenPdfPreview}>Suivant</Button>
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>
          )}

           {order.status === "En attente" && canValidate && (
             <>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm">
                      <Check className="mr-2 h-4 w-4" /> Valider
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Confirmer la validation ?</AlertDialogTitle>
                      <AlertDialogDescription>
                        La commande sera marquée comme validée et prête pour la préparation.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Annuler</AlertDialogCancel>
                      <AlertDialogAction onClick={() => onStatusChange(order.id, "Validé")}>Confirmer</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {userRole === "Patron" && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <AlertDialog>
                          <AlertDialogTrigger asChild>
                              <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                                <X className="mr-2 h-4 w-4" /> Refuser
                              </DropdownMenuItem>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Confirmer le refus</AlertDialogTitle>
                                <AlertDialogDescription>Êtes-vous sûr de vouloir refuser cette commande ?</AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction onClick={() => onStatusChange(order.id, "Refusé")}>Confirmer</AlertDialogAction>
                              </AlertDialogFooter>
                          </AlertDialogContent>
                      </AlertDialog>
                      <DropdownMenuSeparator />
                       <AlertDialog>
                          <AlertDialogTrigger asChild>
                              <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="text-amber-600 focus:bg-amber-100 focus:text-amber-700">
                                <AlertTriangle className="mr-2 h-4 w-4" /> Forcer la validation
                              </DropdownMenuItem>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Forcer la validation ?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  La commande passera au statut "Validé" sans aucune vérification.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction onClick={() => onStatusChange(order.id, "Validé")}>Forcer</AlertDialogAction>
                              </AlertDialogFooter>
                          </AlertDialogContent>
                      </AlertDialog>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
             </>
           )}

           {order.status === "Refusé" && userRole === "Patron" && (
                <>
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button size="sm" variant="outline"><Undo className="mr-2 h-4 w-4" /> Récupérer</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Récupérer la commande ?</AlertDialogTitle>
                            <AlertDialogDescription>La commande retournera dans "En attente".</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction onClick={() => onStatusChange(order.id, "En attente")}>Récupérer</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button size="sm" variant="destructive"><Trash2 className="mr-2 h-4 w-4" /> Supprimer</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Supprimer définitivement ?</AlertDialogTitle>
                            <AlertDialogDescription>Cette action est irréversible.</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction onClick={() => onDeleteRefusedOrder(order.id)}>Supprimer</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
                </>
            )}

        </CardFooter>
      </Card>
      
       {isDetailsOpen && (
        <OrderDetailsDialog 
            isOpen={isDetailsOpen}
            setIsOpen={setIsDetailsOpen}
            order={order}
            products={products}
            onAcknowledgePartial={onAcknowledgePartial}
        />
       )}
        <AlertDialog open={isPdfDialogConfirmCloseOpen} onOpenChange={setIsPdfDialogConfirmCloseOpen}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
                    <AlertDialogDescription>
                        Vos modifications ne seront pas sauvegardées.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Rester</AlertDialogCancel>
                    <AlertDialogAction onClick={() => {
                        setIsPdfDialogConfirmCloseOpen(false);
                        handlePdfDialogClose();
                    }}>Quitter</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>

        <Dialog open={isPdfPreviewOpen} onOpenChange={(open) => !open && resetPdfGenerator()}>
             <DialogContent className="max-w-4xl h-[90vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Aperçu du Bon de Livraison</DialogTitle>
                     <DialogDescription>
                        Vérifiez ou modifiez les prix avant de générer le document final.
                     </DialogDescription>
                </DialogHeader>
                <div className="flex-grow overflow-y-auto -mx-6 px-6">
                    <div className="space-y-2">
                        {pdfItems.map(item => {
                            const product = products.find(p => p.id === item.productId);
                            if (!product) return null;
                            const price = item.sellingPrice || 0;
                            const purchasePrice = product.purchasePrice || 0;
                            const tva = item.tva || product.tva || '0';
                            
                            const handlePriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
                                const newPrice = parseFloat(e.target.value) || 0;
                                setPdfItems(pdfItems.map(i => i.productId === item.productId ? {...i, sellingPrice: newPrice} : i));
                            };

                            const handleMarginCalculation = () => {
                                const margin = calculateMargin(price, purchasePrice, tva);
                            };

                            return (
                                <div key={item.productId} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 p-2 border rounded-md">
                                    <div className="flex items-center gap-4 flex-grow">
                                        <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md" />
                                        <div className="flex-grow">
                                            <p className="font-semibold">{item.productName.toUpperCase()}</p>
                                            <p className="text-sm text-muted-foreground">Qté: {item.originalQuantity}</p>
                                        </div>
                                    </div>
                                    <div className="w-full sm:w-auto">
                                        {isEditingPdfItems ? (
                                            <div className="space-y-2 rounded-md bg-muted/50 p-2">
                                                {userRole === 'Patron' && (
                                                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                                        <span>PA: {purchasePrice.toFixed(2)}€</span>
                                                        <span>TVA: {tva}%</span>
                                                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={handleMarginCalculation}><Calculator className="h-4 w-4"/></Button>
                                                    </div>
                                                )}
                                                <div className="flex items-center gap-2">
                                                  <Label htmlFor={`price-${item.productId}`} className="text-sm">PV</Label>
                                                  <Input 
                                                      id={`price-${item.productId}`}
                                                      type="number" 
                                                      value={price} 
                                                      onChange={handlePriceChange}
                                                      className="h-8"
                                                  />
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="font-semibold text-right sm:text-left">{price.toFixed(3)} €</div>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                </div>
                <DialogFooter className="pt-4 border-t flex-col sm:flex-row sm:justify-between">
                    {userRole === 'Patron' && (
                        <Button variant="outline" onClick={() => setIsEditingPdfItems(!isEditingPdfItems)}>
                           {isEditingPdfItems ? "Verrouiller les prix" : "Modifier les prix"}
                        </Button>
                    )}
                    <div className="flex-grow flex justify-end gap-2">
                      <Button variant="secondary" onClick={() => { setIsPdfPreviewOpen(false); setIsPdfDialogOpen(true); }}>Retour</Button>
                      <AlertDialog>
                          <AlertDialogTrigger asChild>
                              <Button>Générer le PDF</Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                              <AlertDialogHeader>
                                  <AlertDialogTitle>Confirmer la génération ?</AlertDialogTitle>
                                  <AlertDialogDescription>
                                      Le document PDF sera créé avec les informations actuelles. Les prix modifiés pour ce client seront sauvegardés.
                                  </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                  <AlertDialogCancel>Annuler</AlertDialogCancel>
                                  <AlertDialogAction onClick={generatePdf}>Générer</AlertDialogAction>
                              </AlertDialogFooter>
                          </AlertDialogContent>
                      </AlertDialog>
                    </div>
                </DialogFooter>
             </DialogContent>
        </Dialog>
    </>
  );
}

const OrderCard = React.memo(OrderCardComponent);
export default OrderCard;
    


    









    











    