
"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { collection, onSnapshot, query, doc, setDoc, addDoc, orderBy, updateDoc, writeBatch, getDocs, where, deleteDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Product, Client, Document, DocumentItem, Order, UserRole, OrderItem } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { Loader2, ArrowLeft, Plus, Search, Trash2, UserPlus, Eye, Send, FileText, Download, Upload, Pencil } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import Image from "next/image";
import { getPriceHT, calculateMargin, cn, normalizeString } from "@/lib/utils";
import jsPDF from "jspdf";
import "jspdf-autotable";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Checkbox } from "@/components/ui/checkbox";


const generatePdf = (docData: Document, clients: Client[], products: Product[]) => {
    const client = clients.find(c => c.id === docData.clientId);
    if (!client) return;

    const doc = new jsPDF();
    const margin = 10;
    const pageWidth = doc.internal.pageSize.getWidth();
    let autoTableResult: any;

    const drawFooter = (y: number) => {
        const pageHeight = doc.internal.pageSize.getHeight();
        const pageMargin = 10;
        
        let currentY = y;
        if (currentY + 30 > pageHeight - pageMargin) { // Approximate footer height
            doc.addPage();
            currentY = pageMargin;
        }

        const totals = docData.totals;

        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(0, 0, 0);
        doc.text(`Total HT:`, pageWidth - margin - 40, currentY, { align: 'left' });
        doc.text(`${totals.totalHT.toFixed(2)} €`, pageWidth - margin, currentY, { align: 'right' });
        currentY += 7;

        Object.entries(totals.taxes).forEach(([rate, amount]) => {
            if (amount > 0) {
                doc.text(`Dont TVA ${rate}%:`, pageWidth - margin - 40, currentY, { align: 'left' });
                doc.text(`${amount.toFixed(2)} €`, pageWidth - margin, currentY, { align: 'right' });
                currentY += 5;
            }
        });

        doc.setFontSize(12);
        doc.setFont('helvetica', 'bold');
        doc.text(`Total TTC:`, pageWidth - margin - 40, currentY, { align: 'left' });
        doc.text(`${totals.totalTTC.toFixed(2)} €`, pageWidth - margin, currentY, { align: 'right' });
    };

    let y = 15;

    // --- Header ---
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
    
    const clientX = (pageWidth / 2) + 5;
    doc.roundedRect(clientX, 15, (pageWidth / 2) - margin - 5, 40, 3, 3, 'S');
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text(client.name.toUpperCase(), clientX + 5, 23);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(client.address.toUpperCase(), clientX + 5, 30);
    doc.text(`${client.postalCode} ${client.city.toUpperCase()}`, clientX + 5, 35);
    doc.text(client.phone, clientX + 5, 40);
    
    y += 60;

    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text(`${docData.type.toUpperCase()} ${docData.name ? `#${docData.name}` : ''}`, margin, y);
    y += 10;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Date: ${new Date(docData.date).toLocaleDateString()}`, margin, y);
    y += 15;

    // --- Table ---
    const isDeliveryNote = docData.type === 'Bon de livraison';
    const tableHead = isDeliveryNote ? ['Produit'.toUpperCase(), 'Quantité'.toUpperCase()] : ['Produit'.toUpperCase(), 'Quantité'.toUpperCase(), 'Prix U. HT'.toUpperCase(), 'TVA', 'Total HT'.toUpperCase()];
    const itemsToProcess = docData.items;
    const productsMap = new Map(products.map(p => [p.id, p]));

    const tableBody = itemsToProcess.map(item => {
        const product = productsMap.get(item.productId);
        let productName = item.productName.toUpperCase();
        let quantityDisplay = item.originalQuantity.toString();
        
        const isPack = product?.isPack && product.packQuantity && product.packQuantity > 0;
        const packQty = product?.packQuantity || 1;
        const numItems = item.originalQuantity;

        if (product?.isPricePerKg && item.actualWeight) {
            quantityDisplay = `${item.actualWeight} kg @ ${(item.sellingPrice || 0).toFixed(3)}€/kg`;
        } else if (isPack && !item.orderAsUnits) {
            const totalUnits = numItems * packQty;
            quantityDisplay = `${numItems} PACKS DE ${packQty} (${totalUnits} U.)`;
        } else if (isPack && item.orderAsUnits) {
             quantityDisplay = `${numItems} UNITÉ(S)`;
        }

        const row: (string | number)[] = [productName, quantityDisplay];
        
        if (!isDeliveryNote) {
            let lineTotalHT: number;
            let unitPriceHTDisplay: string;
            if (product?.isPricePerKg && item.actualWeight) {
                 const lineTotalTTC = (item.sellingPrice || 0) * (item.actualWeight || 0);
                 lineTotalHT = getPriceHT(lineTotalTTC, item.tva);
                 const unitPriceHT = getPriceHT(item.sellingPrice || 0, item.tva);
                 unitPriceHTDisplay = `${unitPriceHT.toFixed(3)}€/kg`;
            } else {
                const unitPriceTTC = item.sellingPrice || 0;
                const totalUnits = (isPack && !item.orderAsUnits) ? numItems * packQty : numItems;
                const unitPriceHT = getPriceHT(unitPriceTTC, item.tva);
                lineTotalHT = unitPriceHT * totalUnits;
                unitPriceHTDisplay = `${unitPriceHT.toFixed(3)}€`;
            }

            row.push(
                unitPriceHTDisplay,
                `${item.tva || '0'}%`,
                `${lineTotalHT.toFixed(3)} €`
            );
        }
        return row;
    });
    
    autoTableResult = (doc as any).autoTable({
        startY: y,
        head: [tableHead],
        body: tableBody,
        theme: 'grid',
        headStyles: { fontSize: 8 },
        bodyStyles: { fontSize: 8 },
        didDrawPage: (data: any) => {}
    });
    
    if (!isDeliveryNote) {
        const pageHeight = doc.internal.pageSize.getHeight();
        const pageMargin = 10;
        let finalY = autoTableResult.lastAutoTable.finalY;

        const footerContentHeight = 25 + (Object.keys(docData.totals.taxes).filter(rate => docData.totals.taxes[rate] > 0).length * 5);
        
        if (finalY + footerContentHeight > pageHeight - pageMargin) {
             doc.addPage();
             finalY = pageMargin;
        }
        drawFooter(finalY + 10);
    }
    
    doc.save(`${docData.type.toLowerCase().replace(' ', '_')}_${docData.name || 'nouveau'}.pdf`);
}

const generateMergedPdf = (
    selectedDocs: Document[], 
    docType: Document['type'],
    clients: Client[], 
    products: Product[]
) => {
    if (selectedDocs.length === 0) return;
    
    const firstClient = clients.find(c => c.id === selectedDocs[0].clientId);
    if (!firstClient) return;
    
    const doc = new jsPDF();
    const margin = 10;
    const pageWidth = doc.internal.pageSize.getWidth();
    let y = 15;

    // --- Header ---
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
    
    const clientX = (pageWidth / 2) + 5;
    doc.roundedRect(clientX, 15, (pageWidth / 2) - margin - 5, 40, 3, 3, 'S');
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text(firstClient.name.toUpperCase(), clientX + 5, 23);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(firstClient.address.toUpperCase(), clientX + 5, 30);
    doc.text(`${firstClient.postalCode} ${firstClient.city.toUpperCase()}`, clientX + 5, 35);
    doc.text(firstClient.phone, clientX + 5, 40);
    
    y += 60;

    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text(`${docType} Commun`.toUpperCase(), margin, y);
    y += 10;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Date: ${new Date().toLocaleDateString()}`, margin, y);
    y += 15;

    // --- Table ---
    const sortedDocs = selectedDocs.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    
    const mergedItems: DocumentItem[] = [];
    sortedDocs.forEach(d => {
        mergedItems.push(...d.items);
    });

    const isDeliveryNote = docType === 'Bon de livraison';
    const tableHead = isDeliveryNote 
        ? ['Produit'.toUpperCase(), 'Quantité'.toUpperCase()] 
        : ['Produit'.toUpperCase(), 'Quantité'.toUpperCase(), 'Prix U. HT'.toUpperCase(), 'TVA', 'Total HT'.toUpperCase()];
    
    const productsMap = new Map(products.map(p => [p.id, p]));

    const tableBody = mergedItems.map(item => {
        const product = productsMap.get(item.productId);
        let productName = item.productName.toUpperCase();
        let quantityDisplay = item.originalQuantity.toString();
        
        const isPack = product?.isPack && product.packQuantity && product.packQuantity > 0;
        const packQty = product?.packQuantity || 1;
        const numItems = item.originalQuantity;

        if (product?.isPricePerKg && item.actualWeight) {
            quantityDisplay = `${item.actualWeight} kg @ ${(item.sellingPrice || 0).toFixed(3)}€/kg`;
        } else if (isPack && !item.orderAsUnits) {
            const totalUnits = numItems * packQty;
            quantityDisplay = `${numItems} PACKS DE ${packQty} (${totalUnits} U.)`;
        } else if (isPack && item.orderAsUnits) {
             quantityDisplay = `${numItems} UNITÉ(S)`;
        }

        const row: (string | number)[] = [productName, quantityDisplay];
        
        if (!isDeliveryNote) {
            let lineTotalHT: number;
            let unitPriceHTDisplay: string;
            if (product?.isPricePerKg && item.actualWeight) {
                 const lineTotalTTC = (item.sellingPrice || 0) * (item.actualWeight || 0);
                 lineTotalHT = getPriceHT(lineTotalTTC, item.tva);
                 const unitPriceHT = getPriceHT(item.sellingPrice || 0, item.tva);
                 unitPriceHTDisplay = `${unitPriceHT.toFixed(3)}€/kg`;
            } else {
                const unitPriceTTC = item.sellingPrice || 0;
                const totalUnits = (isPack && !item.orderAsUnits) ? numItems * packQty : numItems;
                const unitPriceHT = getPriceHT(unitPriceTTC, item.tva);
                lineTotalHT = unitPriceHT * totalUnits;
                unitPriceHTDisplay = `${unitPriceHT.toFixed(3)}€`;
            }

            row.push(
                unitPriceHTDisplay,
                `${item.tva || '0'}%`,
                `${lineTotalHT.toFixed(3)} €`
            );
        }
        return row;
    });

    let autoTableResult: any;
    
    const drawFooter = (yPos: number) => {
        const pageHeight = doc.internal.pageSize.getHeight();
        
        const recalculatedTotals = {
            totalHT: 0,
            totalTTC: 0,
            taxes: {} as { [key: string]: number },
        };
        
        for (const item of mergedItems) {
            const product = productsMap.get(item.productId);
            const unitPrice = item.sellingPrice || 0;

            let lineTotalTTC: number;
            if (product?.isPricePerKg && item.actualWeight) {
                lineTotalTTC = unitPrice * (item.actualWeight || 0);
            } else {
                const isPack = product?.isPack && product.packQuantity && product.packQuantity > 0;
                const packQty = product?.packQuantity || 1;
                const numItems = item.originalQuantity;
                const totalUnits = (isPack && !item.orderAsUnits) ? numItems * packQty : numItems;
                lineTotalTTC = unitPrice * totalUnits;
            }

            const tva = item.tva || '0';
            const lineTotalHT = getPriceHT(lineTotalTTC, tva);
            const taxForLine = lineTotalTTC - lineTotalHT;

            recalculatedTotals.totalTTC += lineTotalTTC;
            recalculatedTotals.totalHT += lineTotalHT;

            if (!recalculatedTotals.taxes[tva]) {
                recalculatedTotals.taxes[tva] = 0;
            }
            recalculatedTotals.taxes[tva] += taxForLine;
        }

        let currentY = yPos;
        if (currentY + 30 > pageHeight - margin) { // Approximate footer height
            doc.addPage();
            currentY = margin;
        }

        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(0, 0, 0);
        doc.text(`Total HT:`, pageWidth - margin - 40, currentY, { align: 'left' });
        doc.text(`${recalculatedTotals.totalHT.toFixed(2)} €`, pageWidth - margin, currentY, { align: 'right' });
        currentY += 7;

        Object.entries(recalculatedTotals.taxes).forEach(([rate, amount]) => {
            if (amount > 0) {
                doc.text(`Dont TVA ${rate}%:`, pageWidth - margin - 40, currentY, { align: 'left' });
                doc.text(`${amount.toFixed(2)} €`, pageWidth - margin, currentY, { align: 'right' });
                currentY += 5;
            }
        });

        doc.setFontSize(12);
        doc.setFont('helvetica', 'bold');
        doc.text(`Total TTC:`, pageWidth - margin - 40, currentY, { align: 'left' });
        doc.text(`${recalculatedTotals.totalTTC.toFixed(2)} €`, pageWidth - margin, currentY, { align: 'right' });
    };
    
    autoTableResult = (doc as any).autoTable({
        startY: y,
        head: [tableHead],
        body: tableBody,
        theme: 'grid',
        headStyles: { fontSize: 8 },
        bodyStyles: { fontSize: 8 },
    });

    if (!isDeliveryNote) {
        drawFooter(autoTableResult.lastAutoTable.finalY + 10);
    }
    
    doc.save(`${docType.toLowerCase().replace(' ', '_')}_commun.pdf`);
}

function DocumentMergerDialog({
    documents,
    docType,
    clients,
    products,
    onClose,
}: {
    documents: Document[],
    docType: Document['type'],
    clients: Client[],
    products: Product[],
    onClose: () => void,
}) {
    const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
    const [firstSelectedClient, setFirstSelectedClient] = useState<string | null>(null);

    const handleSelectionChange = (docId: string) => {
        const newSelection = selectedDocIds.includes(docId)
            ? selectedDocIds.filter(id => id !== docId)
            : [...selectedDocIds, docId];

        setSelectedDocIds(newSelection);

        if (newSelection.length === 1) {
            const firstDoc = documents.find(d => d.id === newSelection[0]);
            setFirstSelectedClient(firstDoc?.clientId || null);
        } else if (newSelection.length === 0) {
            setFirstSelectedClient(null);
        }
    };

    const filteredList = useMemo(() => {
        if (!firstSelectedClient) {
            return documents;
        }
        return documents.filter(d => d.clientId === firstSelectedClient);
    }, [documents, firstSelectedClient]);

    const handleGenerate = () => {
        const selectedDocs = documents.filter(d => selectedDocIds.includes(d.id));
        generateMergedPdf(selectedDocs, docType, clients, products);
        onClose();
    };

    return (
        <Dialog open={true} onOpenChange={onClose}>
            <DialogContent className="max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Créer un {docType} Commun</DialogTitle>
                    <DialogDescription>
                        Sélectionnez les documents à fusionner. Tous les documents doivent appartenir au même client.
                    </DialogDescription>
                </DialogHeader>
                <ScrollArea className="h-96 my-4 border rounded-md p-2">
                    <div className="space-y-2">
                        {filteredList.map(doc => (
                            <div key={doc.id} className="flex items-center gap-4 p-2 border rounded-md">
                                <Checkbox
                                    id={`check-${doc.id}`}
                                    checked={selectedDocIds.includes(doc.id)}
                                    onCheckedChange={() => handleSelectionChange(doc.id)}
                                />
                                <Label htmlFor={`check-${doc.id}`} className="flex-grow cursor-pointer">
                                    <p className="font-semibold">{doc.name.toUpperCase()}</p>
                                    <p className="text-sm text-muted-foreground">{doc.clientName.toUpperCase()} - {format(new Date(doc.date), 'dd/MM/yyyy')}</p>
                                </Label>
                            </div>
                        ))}
                    </div>
                </ScrollArea>
                <DialogFooter>
                    <Button variant="secondary" onClick={onClose}>Annuler</Button>
                    <Button onClick={handleGenerate} disabled={selectedDocIds.length === 0}>
                        Générer le PDF Commun
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

function NewClientForm({ onAddClient, onClientAdded }: { onAddClient: (client: Omit<Client, 'id'|'customPrices'>) => Promise<Client | undefined>, onClientAdded: (client: Client) => void }) {
    const [name, setName] = useState('');
    const [address, setAddress] = useState('');
    const [postalCode, setPostalCode] = useState('');
    const [city, setCity] = useState('');
    const [phone, setPhone] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const dialogCloseRef = useRef<HTMLButtonElement>(null);


    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSaving(true);
        const newClientData = { name, address, postalCode, city, phone };
        const newClient = await onAddClient(newClientData);
        if (newClient) {
            onClientAdded(newClient);
        }
        setIsSaving(false);
        if (dialogCloseRef.current) {
            dialogCloseRef.current.click();
        }
    };

    return (
        <Dialog>
            <DialogTrigger asChild>
                <Button variant="outline" size="icon"><UserPlus className="h-4 w-4" /></Button>
            </DialogTrigger>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Ajouter un nouveau client</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="new-client-name">Nom du client</Label>
                        <Input id="new-client-name" value={name} onChange={e => setName(e.target.value.toUpperCase())} required />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="new-client-address">Adresse</Label>
                        <Input id="new-client-address" value={address} onChange={e => setAddress(e.target.value.toUpperCase())} required />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="new-client-postalCode">Code Postal</Label>
                            <Input id="new-client-postalCode" value={postalCode} onChange={e => setPostalCode(e.target.value)} required />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="new-client-city">Ville</Label>
                            <Input id="new-client-city" value={city} onChange={e => setCity(e.target.value.toUpperCase())} required />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="new-client-phone">Téléphone</Label>
                        <Input id="new-client-phone" value={phone} onChange={e => setPhone(e.target.value)} />
                    </div>
                    <DialogFooter>
                        <DialogClose asChild>
                           <Button type="button" variant="secondary" ref={dialogCloseRef}>Annuler</Button>
                        </DialogClose>
                        <Button type="submit" disabled={isSaving}>
                            {isSaving ? <Loader2 className="animate-spin" /> : "Enregistrer"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

const DocumentItemRow = React.memo(function DocumentItemRow({
    item,
    product,
    userRole,
    documentType,
    onUpdateItem,
    onRemoveItem,
    onUpdatePurchasePrice,
    onUpdateInvoiceName,
  }: {
    item: DocumentItem;
    product: Product;
    userRole: UserRole;
    documentType: Document['type'];
    onUpdateItem: (productId: string, field: keyof DocumentItem, value: any) => void;
    onRemoveItem: (productId: string) => void;
    onUpdatePurchasePrice: (productId: string, purchasePrice: number) => void;
    onUpdateInvoiceName: (productId: string, name: string) => void;
  }) {
    const [marginOverride, setMarginOverride] = useState<string | undefined>(undefined);
    const [isEditingPrice, setIsEditingPrice] = useState(false);
    const [newPurchasePrice, setNewPurchasePrice] = useState('');
    const [isEditingName, setIsEditingName] = useState(false);
    const [newItemName, setNewItemName] = useState('');

    useEffect(() => {
        setMarginOverride(undefined);
    }, [item.sellingPrice]);

    const isPack = product.isPack && product.packQuantity;
    const packQty = product.packQuantity || 1;
    const itemPurchasePricePerUnit = product.purchasePrice;
    const unitPrice = item.sellingPrice;
    const margin = calculateMargin(unitPrice, itemPurchasePricePerUnit, item.tva);

    const handleMarginChange = (newMarginStr: string) => {
        if (/^$|^(?:\d+|\d*\.?\d*)$/.test(newMarginStr)) {
            setMarginOverride(newMarginStr);
            const newMargin = parseFloat(newMarginStr);
            if (!isNaN(newMargin) && itemPurchasePricePerUnit !== undefined && item.tva) {
                if (newMargin >= 100) return;
                const sellingPriceHT = itemPurchasePricePerUnit / (1 - newMargin / 100);
                const tvaRate = parseFloat(item.tva);
                const newSellingPrice = sellingPriceHT * (1 + tvaRate / 100);
                onUpdateItem(item.productId, 'sellingPrice', newSellingPrice);
            }
        }
    };

    const handleSellingPriceChange = (value: string) => {
        setMarginOverride(undefined);
        onUpdateItem(item.productId, 'sellingPrice', parseFloat(value) || 0);
    };

    const displayedMargin = marginOverride ?? (margin !== null && !isNaN(margin) ? margin.toFixed(2) : '');
    const marginBg = !isNaN(parseFloat(displayedMargin)) ? (parseFloat(displayedMargin) < 5 ? 'bg-red-100 dark:bg-red-900/50' : parseFloat(displayedMargin) > 10 ? 'bg-green-100 dark:bg-green-900/50' : '') : '';

    const showMargin = userRole === 'Patron' && documentType !== 'Bon de livraison';
    
    let lineTotalTTC: number;
    if (product?.isPricePerKg && item.actualWeight) {
        lineTotalTTC = unitPrice * (item.actualWeight || 0);
    } else {
        const totalUnits = (isPack && !item.orderAsUnits) ? item.originalQuantity * packQty : item.originalQuantity;
        lineTotalTTC = unitPrice * totalUnits;
    }


    const handleUpdateItemName = () => {
        if (newItemName) {
            onUpdateItem(item.productId, 'productName', newItemName.toUpperCase());
            onUpdateInvoiceName(item.productId, newItemName.toUpperCase());
        }
        setIsEditingName(false);
    };

    const handleUpdatePurchasePrice = () => {
        if (newPurchasePrice) {
            onUpdatePurchasePrice(product.id, parseFloat(newPurchasePrice) || 0);
        }
        setIsEditingPrice(false);
    };
    
     const handleWeightChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const weightInKg = parseFloat(e.target.value);
        onUpdateItem(item.productId, 'actualWeight', isNaN(weightInKg) ? undefined : weightInKg);
    };


    return (
        <>
            <div className="flex flex-wrap gap-x-4 gap-y-2 items-center p-2 border rounded-md">
                <div className="flex-grow min-w-[200px] space-y-1">
                    <div className="flex items-center gap-2">
                        <p className={cn("font-medium", { "text-red-500": !product.purchasePrice })}>{item.productName.toUpperCase()}</p>
                        {userRole === 'Patron' && (
                            <TooltipProvider>
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => { setIsEditingName(true); setNewItemName(item.productName); }}>
                                            <Pencil className="h-3 w-3" />
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent><p>Modifier le nom de facturation</p></TooltipContent>
                                </Tooltip>
                            </TooltipProvider>
                        )}
                    </div>
                    {documentType !== 'Bon de livraison' && userRole === 'Patron' && (
                        <div className="flex items-center gap-1">
                            <p className="text-xs text-muted-foreground">PA HT: {product.purchasePrice?.toFixed(3) ?? 'N/A'} €</p>
                            <TooltipProvider>
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => {
                                            setIsEditingPrice(true);
                                            setNewPurchasePrice(product.purchasePrice?.toString() ?? '');
                                        }}>
                                            <Pencil className="h-3 w-3" />
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent><p>Modifier le prix d'achat</p></TooltipContent>
                                </Tooltip>
                            </TooltipProvider>
                        </div>
                    )}
                </div>
                
                <div className="flex items-center gap-2 flex-wrap ml-auto">
                    {product.isPricePerKg ? (
                        <div className="relative w-28">
                            <Input type="number" step="any" value={item.actualWeight || ''} onChange={handleWeightChange} className="pr-8" aria-label="Poids en kg"/>
                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">kg</span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2">
                            <Input type="number" value={item.originalQuantity} onChange={e => onUpdateItem(item.productId, 'originalQuantity', parseInt(e.target.value) || 0)} className="w-20" aria-label="Quantité" />
                            {isPack && !item.orderAsUnits && <span className="text-xs text-muted-foreground w-16 text-center">({item.originalQuantity * packQty} u.)</span>}
                        </div>
                    )}
                    
                    {documentType !== 'Bon de livraison' && (
                        <>
                            {showMargin && (
                                <div className="relative w-28">
                                    <Input
                                        type="text"
                                        value={displayedMargin}
                                        onChange={e => handleMarginChange(e.target.value)}
                                        placeholder="Marge"
                                        className={cn("pr-6", marginBg)}
                                        aria-label="Marge"
                                    />
                                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">%</span>
                                </div>
                            )}
                            <Input type="number" step="0.001" value={item.sellingPrice || ''} onChange={e => handleSellingPriceChange(e.target.value)} className={cn("w-24", { "border-red-500": !item.sellingPrice })} placeholder="Prix U." aria-label="Prix de vente" />
                            <Select onValueChange={v => onUpdateItem(item.productId, 'tva', v)} value={item.tva || ""}>
                                <SelectTrigger className="w-24"><SelectValue placeholder="TVA" /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="5.5">5.5%</SelectItem>
                                    <SelectItem value="20">20%</SelectItem>
                                </SelectContent>
                            </Select>
                            <div className="font-semibold w-24 text-right">{lineTotalTTC.toFixed(3)} €</div>
                        </>
                    )}
                     <AlertDialog>
                        <AlertDialogTrigger asChild>
                            <Button variant="destructive" size="icon"><Trash2/></Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
                                <AlertDialogDescription>
                                    Cette action supprimera "{item.productName.toUpperCase()}" de la liste.
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction onClick={() => onRemoveItem(item.productId)}>Supprimer</AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                </div>
            </div>

            <Dialog open={isEditingPrice} onOpenChange={setIsEditingPrice}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Modifier le prix d'achat de "{product.name.toUpperCase()}"</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-2 py-4">
                        <Label htmlFor="new-purchase-price">Nouveau PA HT</Label>
                        <Input id="new-purchase-price" type="number" value={newPurchasePrice} onChange={e => setNewPurchasePrice(e.target.value)} />
                    </div>
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setIsEditingPrice(false)}>Annuler</Button>
                        <Button onClick={handleUpdatePurchasePrice}>Enregistrer</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={isEditingName} onOpenChange={setIsEditingName}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Modifier le nom du produit pour la facturation</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-2 py-4">
                        <Label htmlFor="new-item-name">Nouveau Nom</Label>
                        <Input id="new-item-name" value={newItemName} onChange={e => setNewItemName(e.target.value.toUpperCase())} />
                         <p className="text-sm text-muted-foreground">Ce nom sera sauvegardé et utilisé pour les futures factures.</p>
                    </div>
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setIsEditingName(false)}>Annuler</Button>
                        <Button onClick={handleUpdateItemName}>Enregistrer</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
});


type DocumentCreatorProps = {
    documentType: Document['type'];
    products: Product[];
    clients: Client[];
    onAddClient: (client: Omit<Client, 'id'|'customPrices'>) => Promise<Client | undefined>;
    onSave: (document: Omit<Document, 'id'>, customPrices: {[key: string]: number}, documentIdToUpdate: string | undefined, options: { clearForm: boolean, status: 'En attente' | 'Finalisé' }) => Promise<Document | null>;
    onUpdatePurchasePrice: (productId: string, purchasePrice: number) => void;
    onUpdateInvoiceName: (productId: string, name: string) => void;
    
    initialState: FormState;
    onStateChange: (docType: Document['type'], newState: FormState) => void;
    registerSaveAndClearHandler: (docType: Document['type'], handler: () => Promise<void>) => void;

    userRole: UserRole;
}

function DocumentCreator({ 
    documentType, 
    products, 
    clients, 
    onAddClient, 
    onSave,
    onUpdatePurchasePrice, 
    onUpdateInvoiceName,
    initialState,
    onStateChange,
    registerSaveAndClearHandler,
    userRole 
}: DocumentCreatorProps) {
    const [name, setName] = useState(initialState?.name || '');
    const [clientId, setClientId] = useState(initialState?.clientId || null);
    const [items, setItems] = useState<DocumentItem[]>(initialState?.items || []);
    const [isProductSelectorOpen, setIsProductSelectorOpen] = useState(false);
    const { toast } = useToast();
    const [itemSearch, setItemSearch] = useState('');
    
    const productsMap = useMemo(() => {
        return new Map(products.map(p => [p.id, p]));
    }, [products]);

    const selectedClient = useMemo(() => clients.find(c => c.id === clientId), [clients, clientId]);

    const handleApplyClientPrices = () => {
        if (!selectedClient) {
            toast({
                variant: "destructive",
                title: "Aucun client sélectionné",
                description: "Veuillez d'abord sélectionner un client.",
            });
            return;
        }
    
        setItems(prevItems => {
            return prevItems.map(item => {
                const product = productsMap.get(item.productId);
                if (!product) return item;
    
                const customPrice = selectedClient.customPrices?.[product.id];
                let unitPrice;
    
                if (customPrice !== undefined) {
                     if (product.isPricePerKg) {
                         unitPrice = customPrice;
                     } else if (product.isPack && product.packQuantity && product.packQuantity > 0) {
                         unitPrice = customPrice / product.packQuantity;
                    } else {
                        unitPrice = customPrice;
                    }
                } else {
                    unitPrice = product.sellingPrice || 0;
                }
                return { ...item, sellingPrice: unitPrice };
            });
        });
        toast({
            title: "Prix mis à jour",
            description: `Les prix personnalisés pour ${selectedClient.name.toUpperCase()} ont été appliqués.`,
        });
      };

    useEffect(() => {
        onStateChange(documentType, {
            name,
            clientId,
            items,
            sourceDocId: initialState?.sourceDocId,
            sourceDocType: initialState?.sourceDocType,
            sourceDocStatus: initialState?.sourceDocStatus
        });
    }, [name, clientId, items, documentType, onStateChange, initialState?.sourceDocId, initialState?.sourceDocType, initialState?.sourceDocStatus]);

    const handleClientChange = (newClientId: string | null) => {
        setClientId(newClientId);
    };

    const totals = useMemo(() => {
        let totalHT = 0;
        let totalTTC = 0;
        const taxes: { [key: string]: number } = {};

        for (const item of items) {
            const product = productsMap.get(item.productId);
            const unitPrice = item.sellingPrice || 0;

            let lineTotalTTC: number;
            if (product?.isPricePerKg && item.actualWeight) {
                lineTotalTTC = unitPrice * (item.actualWeight || 0);
            } else {
                const isPack = product?.isPack && product.packQuantity;
                const packQty = product?.packQuantity || 1;
                const numPacksOrUnits = item.originalQuantity;
                const totalUnits = (isPack && !item.orderAsUnits) ? numPacksOrUnits * packQty : numPacksOrUnits;
                lineTotalTTC = unitPrice * totalUnits;
            }
            
            const lineTotalHT = getPriceHT(lineTotalTTC, item.tva);
            const taxForLine = lineTotalTTC - lineTotalHT;

            totalTTC += lineTotalTTC;
            totalHT += lineTotalHT;

            if (!taxes[item.tva]) {
                taxes[item.tva] = 0;
            }
            taxes[item.tva] += taxForLine;
        }

        return { totalHT, totalTTC, taxes };
    }, [items, productsMap]);

    const handleSave = useCallback(async (status: 'Finalisé' | 'En attente', clearForm: boolean) => {
        if (!clientId || items.length === 0 || !name) {
            toast({
                variant: 'destructive',
                title: 'Formulaire incomplet',
                description: 'Veuillez renseigner un nom, un client et au moins un article.',
            });
            return null;
        }

        const newDocument: Omit<Document, 'id'> = {
            name: name,
            type: documentType,
            clientId: clientId,
            clientName: selectedClient?.name || '',
            items,
            date: new Date().toISOString(),
            totals,
            status,
            sourceDocId: initialState?.sourceDocId,
            sourceDocType: initialState?.sourceDocType,
            sourceDocStatus: initialState?.sourceDocStatus,
        };
        
        const customPrices = items.reduce((acc, item) => {
            const product = productsMap.get(item.productId);
            if (product) {
                const priceToStore = (product.isPack && product.packQuantity && !item.orderAsUnits)
                    ? item.sellingPrice * product.packQuantity
                    : item.sellingPrice;
                acc[item.productId] = priceToStore;
            }
            return acc;
        }, {} as {[key: string]: number});
        
        const documentIdToUpdate = initialState?.sourceDocId;
        
        const savedDocument = await onSave(newDocument, customPrices, documentIdToUpdate, { clearForm, status });
        
        if (savedDocument && status === 'Finalisé') {
            generatePdf(savedDocument, clients, products);
        }
        return savedDocument;
    }, [clientId, name, items, documentType, selectedClient, initialState, onSave, products, clients, toast, totals, productsMap]);

    const saveAndClear = useCallback(async () => {
        await handleSave('En attente', true);
    }, [handleSave]);

    useEffect(() => {
        if (registerSaveAndClearHandler) {
            registerSaveAndClearHandler(documentType, saveAndClear);
        }
    }, [registerSaveAndClearHandler, saveAndClear, documentType]);

    const handleAddItem = (product: Product) => {
        if (items.some(item => item.productId === product.id)) {
            toast({
                title: 'Produit déjà ajouté',
                description: `"${product.name.toUpperCase()}" est déjà dans la liste. Modifiez la quantité directement.`
            });
            setIsProductSelectorOpen(false);
            return;
        }

        const customPrice = selectedClient?.customPrices?.[product.id];
        
        let unitPrice: number;
        if (customPrice !== undefined && product) {
             if (product.isPricePerKg) {
                 unitPrice = customPrice;
             } else if (product.isPack && product.packQuantity && product.packQuantity > 0 && !product.isPricePerKg) {
                 unitPrice = customPrice / product.packQuantity;
            } else {
                unitPrice = customPrice;
            }
        } else {
            unitPrice = product?.sellingPrice || 0;
        }
        
        const productName = product.invoiceName || product.name;

        const newItem: DocumentItem = {
            productId: product.id,
            productName: productName.toUpperCase(),
            originalQuantity: 1, 
            sellingPrice: unitPrice,
            tva: product.tva ?? '20',
            orderAsUnits: !product.isPack,
        };
        setItems(prev => [newItem, ...prev]);
        setIsProductSelectorOpen(false);
    };
    
    const handleUpdateItem = useCallback((productId: string, field: keyof DocumentItem, value: any) => {
        setItems(prev => prev.map(item => item.productId === productId ? {...item, [field]: value} : item));
    }, []);

    const handleRemoveItem = useCallback((productId: string) => {
        setItems(prev => prev.filter(item => item.productId !== productId));
    }, []);
    
    const filteredItems = useMemo(() => {
        if (itemSearch.length < 3) return items;
        const normalizedSearch = normalizeString(itemSearch);
        return items.filter(item => normalizeString(item.productName).includes(normalizedSearch));
    }, [items, itemSearch]);
    

    return (
        <Card>
            <CardHeader>
                <CardTitle>Nouvelle {documentType}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
                <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <Label htmlFor="documentName">Nom/Numéro du {documentType}</Label>
                        <Input id="documentName" value={name} onChange={e => setName(e.target.value)} placeholder={`Ex: ${documentType.toUpperCase()}-2024-001`} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="client">Client</Label>
                         <div className="flex gap-2">
                            <Select onValueChange={handleClientChange} value={clientId || ""}>
                                <SelectTrigger id="client">
                                    <SelectValue placeholder="Sélectionner un client" />
                                </SelectTrigger>
                                <SelectContent>
                                    {clients.map(c => <SelectItem key={c.id} value={c.id}>{c.name.toUpperCase()}</SelectItem>)}
                                </SelectContent>
                            </Select>
                            <Button type="button" variant="outline" onClick={handleApplyClientPrices} disabled={!clientId}>
                                Valider
                            </Button>
                             <NewClientForm onAddClient={onAddClient} onClientAdded={(client) => handleClientChange(client.id)} />
                        </div>
                    </div>
                </div>

                <Card>
                    <CardHeader>
                        <div className="flex justify-between items-center flex-wrap gap-4">
                            <h3 className="font-semibold">Articles du {documentType}</h3>
                            <div className="flex gap-2 flex-grow sm:flex-grow-0">
                                <div className="relative flex-grow">
                                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input 
                                        placeholder="Filtrer articles..." 
                                        className="pl-8" 
                                        value={itemSearch} 
                                        onChange={e => setItemSearch(e.target.value)} 
                                    />
                                </div>
                                <Dialog open={isProductSelectorOpen} onOpenChange={setIsProductSelectorOpen}>
                                    <DialogTrigger asChild>
                                        <Button variant="outline"><Plus className="mr-2"/> Ajouter</Button>
                                    </DialogTrigger>
                                    <DialogContent className="max-w-xl">
                                        <DialogHeader><DialogTitle>Ajouter un produit</DialogTitle></DialogHeader>
                                        <ProductSelector products={products} onSelect={handleAddItem} />
                                    </DialogContent>
                                </Dialog>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent className="space-y-2">
                        {filteredItems.length > 0 ? filteredItems.map(item => {
                            const product = productsMap.get(item.productId);
                            if (!product) return null;
                            
                            return (
                                <DocumentItemRow 
                                    key={item.productId}
                                    item={item}
                                    product={product}
                                    userRole={userRole}
                                    documentType={documentType}
                                    onUpdateItem={handleUpdateItem}
                                    onRemoveItem={handleRemoveItem}
                                    onUpdatePurchasePrice={onUpdatePurchasePrice}
                                    onUpdateInvoiceName={onUpdateInvoiceName}
                                />
                            )
                        }) : <p className="text-center text-muted-foreground py-4">Aucun article ajouté.</p>}
                    </CardContent>
                </Card>

                {items.length > 0 && documentType !== 'Bon de livraison' && (
                    <div className="flex justify-end">
                        <div className="w-full sm:w-64 space-y-2 text-right">
                             <p>Total HT: <span className="font-bold">{totals.totalHT.toFixed(2)} €</span></p>
                             {Object.entries(totals.taxes).map(([rate, amount]) => (
                                <p key={rate} className="text-sm text-muted-foreground">Dont TVA {rate}%: {amount.toFixed(2)} €</p>
                             ))}
                             <p className="text-lg font-bold">Total TTC: <span className="text-primary">{totals.totalTTC.toFixed(2)} €</span></p>
                        </div>
                    </div>
                )}
                 
                 <div className="flex justify-end gap-2">
                     <Button variant="outline" onClick={() => handleSave('En attente', false)} disabled={!clientId || items.length === 0 || !name}>
                        Sauvegarder
                     </Button>
                      <Button variant="secondary" onClick={() => handleSave('En attente', true)} disabled={!clientId || items.length === 0 || !name}>
                        Mettre en attente et Nouveau
                     </Button>
                     <Button onClick={() => handleSave('Finalisé', true)} disabled={!clientId || items.length === 0 || !name}>
                        {initialState?.sourceDocId ? 'Mettre à jour et Générer PDF' : 'Finaliser et Générer PDF'}
                     </Button>
                 </div>

            </CardContent>
        </Card>
    );
}

function ProductSelector({ products, onSelect }: { products: Product[], onSelect: (product: Product) => void}) {
    const [search, setSearch] = useState('');
    const filteredProducts = useMemo(() => {
        if (search.length < 3) return [];
        const normalizedSearch = normalizeString(search);
        return products.filter(p => normalizeString(p.name).includes(normalizedSearch));
    }, [products, search]);

    return (
        <div className="space-y-4">
            <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                <Input placeholder="Rechercher un produit (3+ caractères)..." className="pl-10" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <ScrollArea className="h-72">
                <div className="space-y-2">
                    {search.length < 3 ? (
                        <p className="text-center text-muted-foreground pt-10">Veuillez taper au moins 3 caractères pour rechercher.</p>
                    ) : filteredProducts.length > 0 ? (
                        filteredProducts.map(p => (
                            <div key={p.id} className="flex items-center gap-2 p-2 border rounded-md hover:bg-muted">
                                <Image src={p.image} alt={p.name} width={40} height={40} className="rounded" />
                                <span className="flex-grow">{p.name.toUpperCase()}</span>
                                <Button size="sm" onClick={() => onSelect(p)}>Ajouter</Button>
                            </div>
                        ))
                    ) : (
                        <p className="text-center text-muted-foreground pt-10">Aucun produit trouvé.</p>
                    )}
                </div>
            </ScrollArea>
        </div>
    );
}

function HistoryList({
    documents,
    clients,
    products,
    onResume,
    onEdit,
    onDelete,
}: {
    documents: Document[],
    clients: Client[],
    products: Product[],
    onResume: (doc: Document, type: 'Facture' | 'Bon de livraison') => void,
    onEdit: (doc: Document) => void,
    onDelete: (docId: string) => void,
}) {
    const [activeTab, setActiveTab] = useState<Document['type']>('Devis');
    const [docToDelete, setDocToDelete] = useState<Document | null>(null);
    const [docToView, setDocToView] = useState<Document | null>(null);
    const [mergerDocs, setMergerDocs] = useState<Document[] | null>(null);

    const filteredDocs = useMemo(() => {
        return documents.filter(doc => doc.type === activeTab);
    }, [documents, activeTab]);

    return (
        <Card>
            <CardHeader>
                <div className="flex justify-between items-center">
                    <div>
                        <CardTitle>Historique des documents</CardTitle>
                        <CardDescription>Consultez, téléchargez ou reprenez un document existant.</CardDescription>
                    </div>
                    {filteredDocs.length > 0 && (
                         <Button onClick={() => setMergerDocs(filteredDocs)}>
                            {activeTab === 'Devis' && 'Devis Commun'}
                            {activeTab === 'Facture' && 'Facture Commune'}
                            {activeTab === 'Bon de livraison' && 'BL Commun'}
                        </Button>
                    )}
                </div>
            </CardHeader>
            <CardContent>
                <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as Document['type'])}>
                    <TabsList className="grid w-full grid-cols-3">
                        <TabsTrigger value="Devis">Devis</TabsTrigger>
                        <TabsTrigger value="Facture">Factures</TabsTrigger>
                        <TabsTrigger value="Bon de livraison">Bons de livraison</TabsTrigger>
                    </TabsList>
                    <TabsContent value={activeTab} className="mt-4">
                        <ScrollArea className="h-[60vh]">
                            <div className="space-y-2">
                                {filteredDocs.length > 0 ? filteredDocs.map(doc => (
                                    <div key={doc.id} className="flex items-center justify-between p-3 border rounded-md">
                                        <div className="flex items-center">
                                            <div>
                                                <p className="font-semibold">{doc.name.toUpperCase()} <Badge variant="outline" className="ml-2">{doc.type}</Badge> {doc.status === 'En attente' && <Badge variant="secondary" className="ml-2">Brouillon</Badge>}</p>
                                                <p className="text-sm text-muted-foreground">{doc.clientName.toUpperCase()} - {format(new Date(doc.date), 'dd/MM/yyyy')}</p>
                                            </div>
                                        </div>
                                        <div className="flex gap-2">
                                            <Button size="sm" variant="outline" onClick={() => setDocToView(doc)}>
                                                <Eye className="mr-2 h-4 w-4"/> Détails
                                            </Button>
                                            <Button size="sm" variant="outline" onClick={() => generatePdf(doc, clients, products)}>
                                                <Download className="mr-2 h-4 w-4"/> Télécharger
                                            </Button>
                                            <Button size="sm" variant="outline" onClick={() => onEdit(doc)}>
                                                <Pencil className="mr-2 h-4 w-4"/> Modifier
                                            </Button>
                                            {doc.type === 'Devis' && (
                                                <Button size="sm" variant="outline" onClick={() => onResume(doc, 'Facture')}>
                                                    <Send className="mr-2 h-4 w-4"/> Facturer
                                                </Button>
                                            )}
                                            {(doc.type === 'Devis' || doc.type === 'Facture') && (
                                                <Button size="sm" variant="outline" onClick={() => onResume(doc, 'Bon de livraison')}>
                                                    <Send className="mr-2 h-4 w-4"/> BL
                                                </Button>
                                            )}
                                            <Button size="icon" variant="destructive" onClick={() => setDocToDelete(doc)}>
                                                <Trash2 className="h-4 w-4"/>
                                            </Button>
                                        </div>
                                    </div>
                                )) : (
                                    <p className="text-center text-muted-foreground py-10">Aucun document de type "{activeTab}".</p>
                                )}
                            </div>
                        </ScrollArea>
                    </TabsContent>
                </Tabs>
            </CardContent>
             {mergerDocs && (
                <DocumentMergerDialog
                    documents={mergerDocs}
                    docType={activeTab}
                    clients={clients}
                    products={products}
                    onClose={() => setMergerDocs(null)}
                />
            )}
            {docToDelete && (
                <AlertDialog open={!!docToDelete} onOpenChange={() => setDocToDelete(null)}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Êtes-vous sûr ?</AlertDialogTitle>
                            <AlertDialogDescription>
                                Cette action supprimera définitivement le document "{docToDelete.name.toUpperCase()}".
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction onClick={() => { onDelete(docToDelete.id); setDocToDelete(null); }}>
                                Supprimer
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
             {docToView && (
                <Dialog open={!!docToView} onOpenChange={() => setDocToView(null)}>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>Détails du document: {docToView.name.toUpperCase()}</DialogTitle>
                            <DialogDescription>
                                {docToView.clientName.toUpperCase()} - {format(new Date(docToView.date), 'dd/MM/yyyy')}
                            </DialogDescription>
                        </DialogHeader>
                        <div className="py-4 space-y-3">
                            <div className="flex justify-between"><span>Nombre d'articles:</span> <span className="font-semibold">{docToView.items.length}</span></div>
                            <div className="flex justify-between"><span>Total HT:</span> <span className="font-semibold">{docToView.totals.totalHT.toFixed(2)} €</span></div>
                            {Object.entries(docToView.totals.taxes).map(([rate, amount]) => (
                                <div key={rate} className="flex justify-between pl-4 text-sm text-muted-foreground"><span>Dont TVA {rate}%:</span> <span className="font-semibold">{amount.toFixed(2)} €</span></div>
                            ))}
                            <div className="flex justify-between text-lg font-bold border-t pt-2 mt-2"><span>Total TTC:</span> <span className="text-primary">{docToView.totals.totalTTC.toFixed(2)} €</span></div>
                        </div>
                    </DialogContent>
                </Dialog>
            )}
        </Card>
    )
}

function OrderImporter({ orders, onImport, clients, products }: { orders: Order[], onImport: (order: Order) => void, clients: Client[], products: Product[] }) {
    const [search, setSearch] = useState("");
    const [isOpen, setIsOpen] = useState(false);

    const filteredOrders = useMemo(() => {
        if (!search) return orders;
        const normalizedSearch = normalizeString(search);
        return orders.filter(o => 
            (o.name && normalizeString(o.name).includes(normalizedSearch)) || 
            o.id.toLowerCase().includes(normalizedSearch)
        );
    }, [orders, search]);

    const handleImport = (order: Order) => {
        onImport(order);
        setIsOpen(false);
    }

    return (
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogTrigger asChild>
                <Button variant="outline"><Upload className="mr-2"/> Importer une Commande</Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Importer une commande</DialogTitle>
                </DialogHeader>
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                    <Input placeholder="Rechercher par nom ou ID..." className="pl-10" value={search} onChange={e => setSearch(e.target.value)} />
                </div>
                <ScrollArea className="h-96">
                    <div className="space-y-2">
                        {filteredOrders.map(order => (
                            <div key={order.id} className="flex items-center justify-between p-3 border rounded-md">
                                <div>
                                    <p className="font-semibold">{order.name ? order.name.toUpperCase() : `Commande #${order.id.slice(0,5)}`} <Badge variant="secondary" className="ml-2">{order.status}</Badge></p>
                                    <p className="text-sm text-muted-foreground">{clients.find(c => c.id === order.clientId)?.name.toUpperCase() || 'Client inconnu'} - {format(new Date(order.date), 'dd/MM/yyyy')} - {order.items.length} article(s)</p>
                                </div>
                                <Button size="sm" onClick={() => handleImport(order)}>Importer</Button>
                            </div>
                        ))}
                    </div>
                </ScrollArea>
            </DialogContent>
        </Dialog>
    )
}

type DocumentType = 'Devis' | 'Facture' | 'Bon de livraison';
type FormState = {
    name: string;
    clientId: string | null;
    items: DocumentItem[];
    sourceDocId?: string;
    sourceDocType?: DocumentType;
    sourceDocStatus?: 'En attente' | 'Finalisé';
}

const initialFormState: FormState = {
    name: '',
    clientId: null,
    items: [],
};

function BillingPage() {
    const [products, setProducts] = useState<Product[]>([]);
    const [clients, setClients] = useState<Client[]>([]);
    const [documents, setDocuments] = useState<Document[]>([]); 
    const [orders, setOrders] = useState<Order[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const { userRole } = useAuth();
    const { toast } = useToast();
    const [activeTab, setActiveTab] = useState<DocumentType | 'Historique'>('Devis');

    const [formStates, setFormStates] = useState<Record<DocumentType, FormState>>({
        'Devis': initialFormState,
        'Facture': initialFormState,
        'Bon de livraison': initialFormState,
    });
     const [cleanFormStates, setCleanFormStates] = useState<Record<DocumentType, FormState>>({
        'Devis': initialFormState,
        'Facture': initialFormState,
        'Bon de livraison': initialFormState,
    });
    
    const [formKeys, setFormKeys] = useState<Record<DocumentType, number>>({
        'Devis': 1,
        'Facture': 1,
        'Bon de livraison': 1,
    });

    const [pendingTabChange, setPendingTabChange] = useState<string | null>(null);
    const saveAndClearHandlersRef = useRef<Record<string, (() => Promise<void>) | null>>({});
    const [orderToImport, setOrderToImport] = useState<Order | null>(null);


    useEffect(() => {
        setIsLoading(true);
        const productsUnsub = onSnapshot(query(collection(db, "products"), orderBy("name")), (snapshot) => {
            setProducts(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product)));
        });

        const clientsUnsub = onSnapshot(query(collection(db, "clients"), orderBy("name")), (snapshot) => {
            setClients(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Client)));
        }, (error) => {
            console.error("Error fetching clients:", error);
        });

        const documentsUnsub = onSnapshot(query(collection(db, "documents"), orderBy("date", "desc")), (snapshot) => {
            setDocuments(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Document)));
        });
        
        const ordersUnsub = onSnapshot(query(collection(db, "orders"), where("status", "in", ["Livré", "Validé"])), (snapshot) => {
            setOrders(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Order)).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
        });
        
        setIsLoading(false);

        return () => {
            productsUnsub();
            clientsUnsub();
            documentsUnsub();
            ordersUnsub();
        };
    }, []);

    const handleFormStateChange = useCallback((docType: DocumentType, newState: FormState) => {
        setFormStates(prevStates => ({ ...prevStates, [docType]: newState }));
    }, []);

    const handleAddClient = useCallback(async (clientData: Omit<Client, 'id'|'customPrices'>): Promise<Client | undefined> => {
        try {
            const docRef = await addDoc(collection(db, "clients"), clientData);
            const newClient = { id: docRef.id, ...clientData } as Client;
            toast({
                title: 'Client ajouté',
                description: `${newClient.name.toUpperCase()} a été ajouté à votre liste de clients.`
            });
            return newClient;
        } catch (error) {
            console.error("Error adding client:", error);
            toast({
                variant: 'destructive',
                title: 'Erreur',
                description: "Le client n'a pas pu être ajouté."
            });
            return undefined;
        }
    }, [toast]);

    const handleUpdatePurchasePrice = useCallback(async (productId: string, purchasePrice: number) => {
        if (!productId) return;
        try {
            const productRef = doc(db, "products", productId);
            await updateDoc(productRef, { purchasePrice });
            toast({
                title: "Prix d'achat mis à jour",
                description: "Le prix d'achat du produit a été enregistré.",
            });
        } catch (error) {
            console.error("Error updating purchase price:", error);
            toast({
                variant: 'destructive',
                title: 'Erreur',
                description: "Le prix d'achat n'a pas pu être mis à jour."
            });
        }
    }, [toast]);

    const handleUpdateInvoiceName = useCallback(async (productId: string, newName: string) => {
        if (!productId || !newName) return;
        try {
            const productRef = doc(db, "products", productId);
            await updateDoc(productRef, { invoiceName: newName.toUpperCase() });
            toast({
                title: "Nom de facturation mis à jour",
                description: `Le nom pour "${newName.toUpperCase()}" sera utilisé sur les futures factures.`,
            });
        } catch (error) {
            console.error("Error updating invoice name:", error);
            toast({
                variant: 'destructive',
                title: 'Erreur',
                description: "Le nom de facturation n'a pas pu être mis à jour."
            });
        }
    }, [toast]);
    
    const handleSave = useCallback(async (documentData: Omit<Document, 'id'>, customPrices: {[key: string]: number}, documentIdToUpdate: string | undefined, options: { clearForm: boolean, status: 'En attente' | 'Finalisé' }): Promise<Document | null> => {
        try {
            const docType = documentData.type as DocumentType;
            
            let docToSave: any = { ...documentData, status: options.status };
            
            // Properties from FormState that should not be persisted to Firestore
            delete docToSave.sourceDocType;
            delete docToSave.sourceDocStatus;

            // Firestore cannot store `undefined`, so we clean the entire object.
            Object.keys(docToSave).forEach(key => {
                if (docToSave[key] === undefined) {
                    delete docToSave[key];
                }
            });

            // And also clean the items array for nested undefined values.
            if (docToSave.items && Array.isArray(docToSave.items)) {
                docToSave.items = docToSave.items.map((item: any) => {
                    const cleanItem: { [key: string]: any } = { ...item };
                    Object.keys(cleanItem).forEach(key => {
                        if (cleanItem[key] === undefined) {
                            delete cleanItem[key];
                        }
                    });
                    return cleanItem;
                });
            }


            const batch = writeBatch(db);
            
            const isEditing = documentIdToUpdate && documentData.type === (documentData as any).sourceDocType;
            
            const docRef = isEditing
              ? doc(db, 'documents', documentIdToUpdate!)
              : doc(collection(db, 'documents'));
              
             if (isEditing) {
                batch.update(docRef, docToSave);
            } else {
                batch.set(docRef, docToSave);
            }

            const savedDocId = docRef.id;
    
            if (options.status === 'Finalisé') {
                const client = clients.find(c => c.id === documentData.clientId);
                if (client && Object.keys(customPrices).length > 0) {
                    const clientRef = doc(db, 'clients', client.id);
                    const updatedCustomPrices = { ...(client.customPrices || {}), ...customPrices };
                    batch.update(clientRef, { customPrices: updatedCustomPrices });
                }
            }
    
            await batch.commit();

            if (options.status === 'Finalisé') {
                const draftsQuery = query(
                    collection(db, "documents"),
                    where("name", "==", documentData.name),
                    where("type", "==", documentData.type),
                    where("status", "==", "En attente")
                );
                const draftsSnapshot = await getDocs(draftsQuery);
                if (!draftsSnapshot.empty) {
                    const deleteBatch = writeBatch(db);
                    draftsSnapshot.forEach(doc => {
                        if (doc.id !== savedDocId) {
                            deleteBatch.delete(doc.ref);
                        }
                    });
                    await deleteBatch.commit();
                }
            }
            
            toast({
                title: options.status === 'Finalisé' ? `${docType} sauvegardé` : 'Brouillon sauvegardé',
                description: `${documentData.name.toUpperCase()} a été enregistré.`
            });
            
            const savedDoc = { ...docToSave, id: savedDocId! } as Document;
            
            if (options.clearForm) {
                const newFormState: FormState = {
                    name: '',
                    clientId: null,
                    items: [],
                };
                setFormStates(prev => ({
                    ...prev,
                    [docType]: newFormState,
                }));
                setCleanFormStates(prev => ({
                    ...prev,
                    [docType]: newFormState,
                }));
                setFormKeys(prev => ({ ...prev, [docType]: prev[docType] + 1 }));
            } else {
                const newCleanState: FormState = {
                    name: savedDoc.name,
                    clientId: savedDoc.clientId,
                    items: savedDoc.items,
                    sourceDocId: savedDoc.id,
                    sourceDocType: savedDoc.type as DocumentType,
                    sourceDocStatus: savedDoc.status as FormState['sourceDocStatus'],
                };
                setFormStates(prev => ({ ...prev, [docType]: newCleanState }));
                setCleanFormStates(prev => ({ ...prev, [docType]: newCleanState }));
            }
            
            return savedDoc;
    
        } catch (error) {
            console.error("Error saving document:", error);
            toast({
                variant: 'destructive',
                title: 'Erreur de sauvegarde',
                description: `Le document n'a pas pu être sauvegardé.`,
            });
            return null;
        }
    }, [clients, toast]);
    
    const docToState = (doc: Document | Order, targetType: DocumentType): FormState => {
        let name = doc.name || `Import ${doc.id.slice(0,5)}`;
        if ('type' in doc && doc.type !== targetType) {
            if (targetType === 'Facture') name = name.replace(/Devis|Commande|BL/i, 'Facture');
            if (targetType === 'Bon de livraison') name = name.replace(/Devis|Facture|Commande/i, 'BL');
        } else if (!('type' in doc)) { // It's an Order
            if (targetType === 'Facture') name = `Facture Commande ${name}`;
            if (targetType === 'Bon de livraison') name = `BL Commande ${name}`;
        }
        
        let itemsToImport: DocumentItem[] = [];

        if ('items' in doc) {
            const isOrder = 'status' in doc;
            const isDeliveredOrder = isOrder && (doc as Order).status === 'Livré';

            itemsToImport = doc.items
                .map(item => {
                    const quantity = isDeliveredOrder ? ((item as OrderItem).deliveredQuantity ?? 0) : item.originalQuantity;

                    if (isDeliveredOrder && quantity === 0) {
                        return null;
                    }

                    const product = products.find(p => p.id === item.productId);
                    const client = 'clientId' in doc ? clients.find(c => c.id === doc.clientId) : null;
                    
                    let unitPrice: number;
                    const customPackPrice = client?.customPrices?.[item.productId];

                    if (item.sellingPrice !== undefined) {
                        unitPrice = item.sellingPrice;
                    } else if (customPackPrice !== undefined && product) {
                        if (product.isPricePerKg) {
                            unitPrice = customPackPrice;
                        } else if (product.isPack && product.packQuantity && product.packQuantity > 0 && !item.orderAsUnits) {
                           unitPrice = customPackPrice / product.packQuantity;
                        } else {
                           unitPrice = customPackPrice;
                        }
                    } else {
                        unitPrice = product?.sellingPrice || 0;
                    }
                    
                    const productName = product?.invoiceName || item.productName || product?.name || 'Produit inconnu';

                    let totalWeight: number | undefined;
                    if (isOrder) {
                        const orderItem = item as OrderItem;
                        if (orderItem.actualWeights && orderItem.actualWeights.length > 0) {
                            totalWeight = orderItem.actualWeights.reduce((sum, w) => sum + w, 0);
                        }
                    } else {
                        totalWeight = (item as DocumentItem).actualWeight;
                    }

                    return {
                        productId: item.productId,
                        productName: productName.toUpperCase(),
                        originalQuantity: quantity, 
                        sellingPrice: unitPrice,
                        tva: item.tva || product?.tva || '20',
                        actualWeight: totalWeight,
                        orderAsUnits: item.orderAsUnits,
                    };
                })
                .filter((item): item is DocumentItem => item !== null);
        }
        
        return {
            name: name,
            clientId: 'clientId' in doc ? doc.clientId || null : null,
            items: itemsToImport,
            sourceDocId: doc.id,
            sourceDocType: 'type' in doc ? doc.type as DocumentType : undefined,
            sourceDocStatus: 'status' in doc ? doc.status as FormState['sourceDocStatus'] : undefined,
        }
    };
    
    const handleResumeDocument = (docToResume: Document, type: DocumentType) => {
        const stateToSet = docToState(docToResume, type);
        setFormStates(prev => ({...prev, [type]: stateToSet}));
        setCleanFormStates(prev => ({...prev, [type]: stateToSet}));
        setFormKeys(prev => ({ ...prev, [type]: prev[type] + 1 }));
        setActiveTab(type);
    }
    
    const handleEditDocument = (docToEdit: Document) => {
        const stateToSet = docToState(docToEdit, docToEdit.type);
        const docType = docToEdit.type as DocumentType;
        setFormStates(prev => ({...prev, [docType]: stateToSet}));
        setCleanFormStates(prev => ({...prev, [docType]: stateToSet}));
        setFormKeys(prev => ({ ...prev, [docType]: prev[docType] + 1 }));
        setActiveTab(docType);
    };

    const handleDeleteDocument = async (docId: string) => {
        try {
            await deleteDoc(doc(db, "documents", docId));
            toast({
                title: 'Document supprimé',
                description: 'Le document a été supprimé de l\'historique.'
            });
        } catch (error) {
            console.error("Error deleting document:", error);
            toast({
                variant: 'destructive',
                title: 'Erreur de suppression',
                description: `Le document n'a pas pu être supprimé.`,
            });
        }
    };
    
    const isFormDirty = (docType: DocumentType): boolean => {
        if (!formStates[docType] || !cleanFormStates[docType]) return false;
        const isDifferentFromClean = JSON.stringify(formStates[docType]) !== JSON.stringify(cleanFormStates[docType]);
        const isDifferentFromInitial = JSON.stringify(formStates[docType]) !== JSON.stringify(initialFormState);
        return isDifferentFromClean && isDifferentFromInitial;
    };

    const confirmImportAndReplace = () => {
        if (!orderToImport || activeTab === 'Historique') return;
        const targetTab = activeTab as DocumentType;
        const stateToImport = docToState(orderToImport, targetTab);
        setFormStates(prev => ({ ...prev, [targetTab]: stateToImport }));
        setCleanFormStates(prev => ({...prev, [targetTab]: stateToImport}));
        setFormKeys(prev => ({ ...prev, [targetTab]: prev[targetTab] + 1 }));
        setOrderToImport(null);
    };
    
    const confirmImportAndMerge = () => {
        if (!orderToImport || activeTab === 'Historique') return;
        const targetTab = activeTab as DocumentType;

        const currentState = formStates[targetTab];
        const newOrderData = docToState(orderToImport, targetTab);

        const mergedItemsMap = new Map<string, DocumentItem>();

        currentState.items.forEach(item => {
            const key = `${item.productId}-${item.orderAsUnits ?? false}`;
            mergedItemsMap.set(key, { ...item });
        });

        newOrderData.items.forEach(newItem => {
            const key = `${newItem.productId}-${newItem.orderAsUnits ?? false}`;
            if (mergedItemsMap.has(key)) {
                const existingItem = mergedItemsMap.get(key)!;
                existingItem.originalQuantity += newItem.originalQuantity;

                if (existingItem.actualWeight !== undefined && newItem.actualWeight !== undefined) {
                    existingItem.actualWeight += newItem.actualWeight;
                } else if (newItem.actualWeight !== undefined) {
                    existingItem.actualWeight = newItem.actualWeight;
                }
            } else {
                mergedItemsMap.set(key, newItem);
            }
        });
        
        const mergedItems = Array.from(mergedItemsMap.values());
        
        const newName = `${currentState.name} + ${orderToImport.name || `Commande #${orderToImport.id.slice(0,5)}`}`;

        const newState: FormState = {
            ...currentState,
            name: newName,
            items: mergedItems,
        };

        setFormStates(prev => ({ ...prev, [targetTab]: newState }));
        setCleanFormStates(prev => ({...prev, [targetTab]: newState}));
        setFormKeys(prev => ({ ...prev, [targetTab]: prev[targetTab] + 1 }));
        setOrderToImport(null);
    };

    const handleImportOrder = (order: Order) => {
        if (activeTab === 'Historique') return;
        const targetTab = activeTab as DocumentType;
    
        if (formStates[targetTab].items.length > 0 || formStates[targetTab].sourceDocId) {
            setOrderToImport(order);
        } else {
            const stateToImport = docToState(order, targetTab);
            setFormStates(prev => ({ ...prev, [targetTab]: stateToImport }));
            setCleanFormStates(prev => ({...prev, [targetTab]: stateToImport}));
            setFormKeys(prev => ({ ...prev, [targetTab]: prev[targetTab] + 1 }));
        }
    };
    
    const handleTabSwitchAttempt = (newTab: string) => {
        if(activeTab === newTab || activeTab === 'Historique') {
            setActiveTab(newTab as any);
            return;
        }

        if (isFormDirty(activeTab as DocumentType)) {
            setPendingTabChange(newTab);
        } else {
            setActiveTab(newTab as any);
        }
    };
    
    const handleConfirmTabChange = async (action: 'discard' | 'save_and_quit') => {
        if (!pendingTabChange) return;

        const docType = activeTab as DocumentType;
        if (action === 'save_and_quit') {
            const handler = saveAndClearHandlersRef.current[docType];
            if (handler) {
                await handler();
            }
        } else { // discard
            setFormStates(prev => ({ ...prev, [docType]: cleanFormStates[docType] }));
        }
        
        setActiveTab(pendingTabChange as any);
        setPendingTabChange(null);
    };

    const registerSaveAndClearHandler = useCallback((docType: DocumentType, handler: () => Promise<void>) => {
        saveAndClearHandlersRef.current[docType] = handler;
    }, []);


    if (isLoading) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-background">
                <Loader2 className="h-16 w-16 animate-spin text-primary" />
            </div>
        );
    }
    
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

    return (
        <div className="container mx-auto p-4 sm:p-6 lg:p-8">
            <header className="flex items-center mb-6 pb-4 border-b">
                 <Button variant="outline" size="icon" className="mr-4" asChild>
                    <Link href="/">
                        <ArrowLeft className="h-4 w-4" />
                    </Link>
                </Button>
                <h1 className="text-3xl font-bold font-headline text-foreground">
                    Facturation
                </h1>
                <div className="ml-auto">
                    {activeTab !== 'Historique' && (
                        <OrderImporter orders={orders} onImport={handleImportOrder} clients={clients} products={products} />
                    )}
                </div>
            </header>
            
             <Tabs value={activeTab} onValueChange={handleTabSwitchAttempt} className="w-full">
                <TabsList className="grid w-full grid-cols-4">
                    <TabsTrigger value="Devis"><FileText className="mr-2"/>Devis</TabsTrigger>
                    <TabsTrigger value="Facture"><FileText className="mr-2"/>Factures</TabsTrigger>
                    <TabsTrigger value="Bon de livraison"><FileText className="mr-2"/>Bons de livraison</TabsTrigger>
                    <TabsTrigger value="Historique"><FileText className="mr-2"/>Historique</TabsTrigger>
                </TabsList>
                
                {(['Devis', 'Facture', 'Bon de livraison'] as DocumentType[]).map(docType => (
                     <TabsContent key={docType} value={docType} className="mt-6">
                        <DocumentCreator 
                            key={formKeys[docType]}
                            documentType={docType}
                            products={products}
                            clients={clients}
                            onAddClient={handleAddClient}
                            onSave={handleSave}
                            onUpdatePurchasePrice={handleUpdatePurchasePrice}
                            onUpdateInvoiceName={handleUpdateInvoiceName}
                            initialState={formStates[docType]}
                            onStateChange={handleFormStateChange}
                            registerSaveAndClearHandler={registerSaveAndClearHandler}
                            userRole={userRole}
                        />
                    </TabsContent>
                ))}

                 <TabsContent value="Historique" className="mt-6">
                    <HistoryList documents={documents} clients={clients} products={products} onResume={handleResumeDocument} onEdit={handleEditDocument} onDelete={handleDeleteDocument} />
                 </TabsContent>
             </Tabs>
             
             <Dialog open={!!pendingTabChange} onOpenChange={(open) => !open && setPendingTabChange(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Vous avez un document en cours</DialogTitle>
                        <DialogDescription>
                            Vos modifications n'ont pas été sauvegardées. Voulez-vous quitter sans sauvegarder ?
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setPendingTabChange(null)}>Rester</Button>
                        <Button onClick={() => handleConfirmTabChange('save_and_quit')}>Enregistrer et quitter</Button>
                        <Button variant="destructive" onClick={() => handleConfirmTabChange('discard')}>Quitter sans sauvegarder</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

             <Dialog open={!!orderToImport} onOpenChange={(open) => !open && setOrderToImport(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Importer une nouvelle commande ?</DialogTitle>
                        <DialogDescription>
                            Une commande est déjà en cours. Voulez-vous remplacer la commande actuelle ou la fusionner avec la nouvelle ?
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setOrderToImport(null)}>Annuler</Button>
                        <Button variant="outline" onClick={confirmImportAndReplace}>Remplacer</Button>
                        <Button onClick={confirmImportAndMerge}>Fusionner</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

export default BillingPage;
