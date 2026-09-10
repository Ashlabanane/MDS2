

"use client";

import { useState, useMemo } from 'react';
import type { Product, Location, Supplier } from '@/lib/types';
import Image from "next/image";
import jsPDF from "jspdf";
import "jspdf-autotable";
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Archive, Check, Download, ClipboardCheck, ZoomIn } from 'lucide-react';
import { DlcPicker } from '../products/StockEditDialog';
import { parseISO } from 'date-fns';
import { Badge } from '../ui/badge';
import { getPriceHT } from '@/lib/utils';
import ProductDetailDialog from '../products/ProductDetailDialog';
import ProductForm from '../products/ProductForm';


type InventoryProps = {
  products: Product[];
  locations: Location[];
  suppliers: Supplier[];
  onUpdateProductDetails: (productId: string, updates: Partial<Product>) => void;
  onUpdateProduct: (product: Product, newImage?: string) => void;
  onDeleteProduct: (productId: string) => void;
  categories: any[];
  rayons: any[];
};

export default function Inventory({ products, locations, suppliers, onUpdateProductDetails, onUpdateProduct, onDeleteProduct, categories, rayons }: InventoryProps) {
  const [inventoriedItems, setInventoriedItems] = useState<Set<string>>(new Set());
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [editData, setEditData] = useState<{ location: string, stock: number | string, dlc?: Date }>({ location: "", stock: "" });
  const [zoomedProduct, setZoomedProduct] = useState<Product | null>(null);
  const [productToEditInForm, setProductToEditInForm] = useState<Product | null>(null);

  const groupedProducts = useMemo(() => {
    const groups: { [key: string]: Product[] } = {};
    products.forEach(p => {
      const locationName = locations.find(l => l.id === p.locationId)?.name || "Non classé";
      if (!groups[locationName]) {
        groups[locationName] = [];
      }
      groups[locationName].push(p);
    });
    return Object.keys(groups).sort().reduce((acc, key) => {
        acc[key] = groups[key];
        return acc;
    }, {} as { [key: string]: Product[] });
  }, [products, locations]);

  const handleToggleInventoried = (productId: string) => {
    setInventoriedItems(prev => {
      const newSet = new Set(prev);
      if (newSet.has(productId)) {
        newSet.delete(productId);
      } else {
        newSet.add(productId);
      }
      return newSet;
    });
  };

  const handleEdit = (product: Product) => {
    setEditProduct(product);
    setEditData({
      location: product.locationId || "",
      stock: product.stock,
      dlc: product.dlc ? parseISO(product.dlc) : undefined,
    });
  };
  
  const handleOpenEditForm = (product: Product) => {
    setZoomedProduct(null);
    setProductToEditInForm(product);
  };
  
  const handleSaveProduct = (productData: Omit<Product, 'id' | 'image'>, newImage?: string) => {
    if (productToEditInForm) {
      onUpdateProduct({ ...productToEditInForm, ...productData }, newImage);
      setProductToEditInForm(null);
    }
  };
  
  const handleDeleteProductFromForm = (productId: string) => {
    onDeleteProduct(productId);
    setProductToEditInForm(null);
  };

  const handleSaveEdit = () => {
    if (editProduct) {
      onUpdateProductDetails(editProduct.id, { 
        locationId: editData.location, 
        stock: Number(editData.stock), 
        dlc: editData.dlc?.toISOString() 
      });
      setEditProduct(null);
    }
  };
  
  const isInventoryComplete = inventoriedItems.size > 0;

  const generatePdf = () => {
    const productsToInclude = products.filter(p => inventoriedItems.has(p.id) && p.stock > 0);

    if (productsToInclude.length === 0) {
        return;
    }

    const doc = new jsPDF();
    
    const groupedBySupplier = productsToInclude.reduce((acc, product) => {
        const supplierName = suppliers.find(s => s.id === product.supplierId)?.name || 'Fournisseur non spécifié';
        if (!acc[supplierName]) {
            acc[supplierName] = [];
        }
        acc[supplierName].push(product);
        return acc;
    }, {} as Record<string, Product[]>);

    let summaryData: { supplierName: string, totalHT: number, totalHT55: number, totalHT20: number }[] = [];
    let isFirstPage = true;

    for (const supplierName in groupedBySupplier) {
        if (!isFirstPage) {
            doc.addPage();
        }
        
        doc.setFontSize(18);
        doc.text("Inventaire de Fin d'Année", 14, 22);
        doc.setFontSize(11);
        doc.text(`Date: ${new Date().toLocaleDateString()}`, 14, 30);

        doc.setFontSize(14);
        doc.text(`Fournisseur: ${supplierName}`, 14, 45);

        const tableColumn = ["Produit", "Stock", "Prix Achat HT", "Valeur Achat HT"];
        const tableRows: any[] = [];
        
        let supplierTotalHT = 0;
        let supplierTotalHT55 = 0;
        let supplierTotalHT20 = 0;
        
        groupedBySupplier[supplierName].forEach(product => {
            const purchasePriceHT = product.purchasePrice || 0;
            const stockUnits = product.isPack ? product.stock * (product.packQuantity || 1) : product.stock;
            const stockValueHT = stockUnits * purchasePriceHT;

            supplierTotalHT += stockValueHT;
            
            if (product.tva === '5.5') {
                supplierTotalHT55 += stockValueHT;
            } else if (product.tva === '20') {
                supplierTotalHT20 += stockValueHT;
            }

            tableRows.push([
                product.name.toUpperCase(),
                product.isPack ? `${product.stock.toFixed(2)} (${stockUnits} u.)` : product.stock,
                `${purchasePriceHT.toFixed(2)} €`,
                `${stockValueHT.toFixed(2)} €`,
            ]);
        });

        (doc as any).autoTable({
            head: [tableColumn],
            body: tableRows,
            startY: 50,
            theme: 'grid',
        });

        let finalY = (doc as any).lastAutoTable.finalY || 50;
        if (finalY > 240) { doc.addPage(); finalY = 20; }

        doc.setFontSize(12);
        doc.setFont('helvetica', 'bold');
        doc.text('Total pour ce fournisseur:', 14, finalY + 10);
        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        
        finalY += 17;
        doc.text(`Total HT (TVA 5.5%): ${supplierTotalHT55.toFixed(2)} €`, 14, finalY);
        finalY += 7;
        doc.text(`Total HT (TVA 20%): ${supplierTotalHT20.toFixed(2)} €`, 14, finalY);
        finalY += 7;
        doc.setFont('helvetica', 'bold');
        doc.text(`Total Achat HT: ${supplierTotalHT.toFixed(2)} €`, 14, finalY);

        summaryData.push({ supplierName, totalHT: supplierTotalHT, totalHT55: supplierTotalHT55, totalHT20: supplierTotalHT20 });
        isFirstPage = false;
    }

    // Summary Page
    doc.addPage();
    doc.setFontSize(18);
    doc.text("Récapitulatif de l'Inventaire", 14, 22);
    
    const summaryTableHead = ["Fournisseur", "Total Achat HT"];
    const summaryTableBody = summaryData.map(s => [s.supplierName, `${s.totalHT.toFixed(2)} €`]);

    (doc as any).autoTable({
        head: [summaryTableHead],
        body: summaryTableBody,
        startY: 30,
        theme: 'grid',
    });

    let finalY = (doc as any).lastAutoTable.finalY || 30;

    const grandTotalHT = summaryData.reduce((acc, s) => acc + s.totalHT, 0);
    const grandTotalHT55 = summaryData.reduce((acc, s) => acc + s.totalHT55, 0);
    const grandTotalHT20 = summaryData.reduce((acc, s) => acc + s.totalHT20, 0);

    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('Total Général de l\'Inventaire', 14, finalY + 15);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'normal');
    
    finalY += 22;
    doc.text(`Total HT (TVA 5.5%): ${grandTotalHT55.toFixed(2)} €`, 14, finalY);
    finalY += 7;
    doc.text(`Total HT (TVA 20%): ${grandTotalHT20.toFixed(2)} €`, 14, finalY);
    finalY += 7;
    doc.setFont('helvetica', 'bold');
    doc.text(`Total Achat HT: ${grandTotalHT.toFixed(2)} €`, 14, finalY);

    doc.save('inventaire.pdf');
    setInventoriedItems(new Set());
  };

  return (
    <>
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
          <CardTitle className="flex items-center gap-2"><ClipboardCheck/> Inventaire</CardTitle>
           <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button><Download className="mr-2"/> Générer le PDF</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Générer le PDF d'inventaire ?</AlertDialogTitle>
                  <AlertDialogDescription>Le document sera créé avec les données de stock des produits marqués comme "faits".</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                    <AlertDialogAction onClick={generatePdf}>Générer</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
           </AlertDialog>
        </div>
        <CardDescription>
            Passez en revue chaque produit, mettez à jour si nécessaire, et marquez-le comme "fait".
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Accordion type="multiple" className="w-full space-y-2">
            {Object.entries(groupedProducts).map(([locationName, productsInLocation]) => (
                <AccordionItem value={locationName} key={locationName} className="border rounded-md px-4 bg-card">
                    <AccordionTrigger className="text-lg font-semibold hover:no-underline">{locationName}</AccordionTrigger>
                    <AccordionContent className="pt-4 space-y-2">
                       {productsInLocation.map(product => {
                           const isDone = inventoriedItems.has(product.id);
                           const stockValue = product.isPack ? product.stock.toFixed(2) : product.stock;
                           return (
                             <div key={product.id} className={`flex items-center gap-4 p-2 rounded-md transition-colors ${isDone ? 'bg-green-100 dark:bg-green-900/50' : 'bg-background'}`}>
                                <div className="relative group cursor-pointer" onClick={() => setZoomedProduct(product)}>
                                    <Image src={product.image} alt={product.name} width={40} height={40} className="rounded-md object-cover"/>
                                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                                        <ZoomIn className="h-5 w-5 text-white"/>
                                    </div>
                                </div>
                                <div className="flex-grow">
                                    <p className="font-semibold">{product.name.toUpperCase()}</p>
                                    <Badge variant={product.stock > 0 ? "secondary" : "destructive"}>
                                        Stock: {stockValue} {product.isPack ? 'packs' : ''}
                                    </Badge>
                                </div>
                                <div className="flex gap-2">
                                    <Button variant="outline" size="icon" onClick={() => handleEdit(product)}>
                                        <Archive className="h-4 w-4"/>
                                    </Button>
                                    <Button variant={isDone ? "secondary" : "default"} size="icon" onClick={() => handleToggleInventoried(product.id)}>
                                        <Check className="h-4 w-4"/>
                                    </Button>
                                </div>
                             </div>
                           )
                       })}
                    </AccordionContent>
                </AccordionItem>
            ))}
        </Accordion>
      </CardContent>
    </Card>
      <Dialog open={!!editProduct} onOpenChange={(open) => !open && setEditProduct(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mettre à jour: {editProduct?.name.toUpperCase()}</DialogTitle>
          </DialogHeader>
           <div className="py-4 space-y-4">
                 <div>
                    <Label>Localisation</Label>
                    <Select onValueChange={(value) => setEditData(d => ({...d, location: value}))} value={editData.location}>
                        <SelectTrigger>
                            <SelectValue placeholder="Choisir une nouvelle localisation" />
                        </SelectTrigger>
                        <SelectContent>
                            {locations.map((loc) => (
                                <SelectItem key={loc.id} value={loc.id}>
                                    {loc.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                 </div>
                 <div>
                    <Label>Stock</Label>
                    <Input type="number" step="any" value={editData.stock} onChange={(e) => setEditData(d => ({...d, stock: e.target.value}))}/>
                 </div>
                 <div>
                    <Label>DLC</Label>
                    <DlcPicker value={editData.dlc} onChange={(date) => setEditData(d => ({...d, dlc: date}))} disabled={false} />
                 </div>
            </div>
            <DialogFooter>
                <Button variant="ghost" onClick={() => setEditProduct(null)}>Annuler</Button>
                <Button onClick={handleSaveEdit}>Sauvegarder</Button>
            </DialogFooter>
        </DialogContent>
      </Dialog>
       <ProductDetailDialog
        product={zoomedProduct}
        locations={locations}
        suppliers={suppliers}
        onOpenChange={() => setZoomedProduct(null)}
        onEdit={handleOpenEditForm}
      />
       {productToEditInForm && (
        <ProductForm 
            isOpen={!!productToEditInForm} 
            setIsOpen={(open) => !open && setProductToEditInForm(null)}
            productToEdit={productToEditInForm} 
            onSave={handleSaveProduct}
            onDelete={handleDeleteProductFromForm}
            categories={categories}
            locations={locations}
            suppliers={suppliers}
            rayons={rayons}
            allProducts={products}
        />
       )}
    </>
  );
}

    




      

